// Library: download many videos and sounds, keep them on this device, use them offline.
export const MAX_BATCH = 300, BIG = 200e6;
const API = 'https://commons.wikimedia.org/w/api.php';
const EXT = { webm: 'video/webm', mp4: 'video/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4' };
const extOf = url => new URL(url).pathname.split('.').pop().toLowerCase();
const plain = html => new DOMParser().parseFromString(html ?? '', 'text/html').body.textContent.trim().slice(0, 80);
const BLOCKED = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|twitter\.com|x\.com|netflix\.com|spotify\.com)$/i;

/** Free-licensed files from Wikimedia Commons. */
export async function search(words, kind, offset = 0) {
  const q = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrnamespace: 6, gsrlimit: 50, gsroffset: offset,
    gsrsearch: `filetype:${kind} ${words}`, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'LicenseShortName|Artist' });
  const r = await fetch(`${API}?${q}`);
  if (!r.ok) throw new Error(`Search failed (${r.status})`);
  const j = await r.json();
  const items = Object.values(j.query?.pages ?? {}).sort((a, b) => a.index - b.index).flatMap(p => {
    const i = p.imageinfo?.[0];
    if (!i || !EXT[extOf(i.url)]?.startsWith(kind)) return [];
    return [{ url: i.url, name: p.title.replace(/^File:/, ''), size: i.size, licence: plain(i.extmetadata?.LicenseShortName?.value) || 'see source', author: plain(i.extmetadata?.Artist?.value) }];
  });
  return { items, next: j.continue?.gsroffset };
}

/** Swaps video links for a smaller copy made by Wikimedia, where one exists. */
export async function smaller(items, height) {
  const out = [...items];
  for (let at = 0; at < out.length; at += 40) {
    const part = out.slice(at, at + 40);
    const q = new URLSearchParams({ action: 'query', format: 'json', origin: '*', titles: part.map(x => `File:${x.name}`).join('|'), prop: 'videoinfo', viprop: 'derivatives' });
    try {
      const j = await (await fetch(`${API}?${q}`)).json();
      for (const p of Object.values(j.query?.pages ?? {})) {
        const i = out.findIndex(x => x.name === p.title.replace(/^File:/, ''));
        const best = (p.videoinfo?.[0]?.derivatives ?? []).filter(d => /webm|mp4/.test(d.type) && d.height > 0 && d.height <= height && d.src)
          .sort((a, b) => b.height - a.height)[0];
        if (i >= 0 && best) out[i] = { ...out[i], url: best.src, size: undefined };
      }
    } catch { /* keep the originals */ }
  }
  return out;
}

export function fromLinks(text) {
  return [...new Set(text.split(/\s+/).filter(Boolean))].map(url => ({ url }));
}

async function fetchOne({ url, name, licence, author }) {
  let u;
  try { u = new URL(url); } catch { throw new Error('not a web link'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('not a web link');
  if (BLOCKED.test(u.hostname)) throw new Error('this site does not allow downloads by other apps');
  let r;
  try { r = await fetch(u); } catch { throw new Error('no internet, or the site blocks downloading'); }
  if (!r.ok) throw new Error(`the site answered ${r.status}`);
  const sent = (r.headers.get('content-type') ?? '').split(';')[0];
  const type = /^(video|audio)\//.test(sent) ? sent : EXT[extOf(url)];
  if (!type) throw new Error('not a direct video or audio file link');
  const body = await r.blob();
  name ??= decodeURIComponent(u.pathname.split('/').pop() || 'download');
  return { id: url, name, licence, author, source: url, size: body.size, blob: new Blob([body], { type }) };
}

let dbp; // separate from the project store, so "New project" keeps the library
const db = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('simopos-library', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('items', { keyPath: 'id' }); r.result.createObjectStore('files'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function run(stores, mode, fn) {
  const tx = (await db()).transaction(stores, mode), req = fn(tx);
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req?.result); tx.onerror = tx.onabort = () => no(tx.error); });
}
export const list = () => run(['items'], 'readonly', tx => tx.objectStore('items').getAll());
export const file = id => run(['files'], 'readonly', tx => tx.objectStore('files').get(id));
export const remove = id => run(['items', 'files'], 'readwrite', tx => { tx.objectStore('items').delete(id); tx.objectStore('files').delete(id); });
const keep = ({ blob, ...item }) => run(['items', 'files'], 'readwrite', tx => {
  tx.objectStore('items').put({ ...item, type: blob.type, added: Date.now() }); tx.objectStore('files').put(blob, item.id);
});

/** Downloads three at a time. Returns { saved, failed: [{name, why}] }. */
export async function download(wanted, progress) {
  navigator.storage?.persist?.().catch(() => {});
  const queue = wanted.slice(0, MAX_BATCH), failed = [];
  let saved = 0, done = 0, full = false;
  const worker = async () => {
    for (let item; !full && (item = queue.shift());) {
      try { await keep(await fetchOne(item)); saved++; }
      catch (e) {
        if (e?.name === 'QuotaExceededError') full = true;
        failed.push({ name: item.name ?? item.url, why: full ? 'phone storage for this site is full' : e.message });
      }
      progress(++done, Math.min(wanted.length, MAX_BATCH));
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return { saved, failed };
}
