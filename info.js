// Info: search Wikipedia without any key, read pages, and keep copies on this device for offline reading.
const KEY = 'simopos-pages', MAX_PAGES = 40, MAX_CHARS = 60000;
export const LANGS = ['en', 'sw', 'lg', 'fr', 'ar'];
const api = (lang, params) => `https://${LANGS.includes(lang) ? lang : 'en'}.wikipedia.org/w/api.php?` +
  new URLSearchParams({ action: 'query', format: 'json', origin: '*', ...params });
export const searchUrl = (lang, words) => api(lang, { generator: 'search', gsrsearch: words, gsrlimit: '10', prop: 'extracts', exintro: '1', explaintext: '1', exlimit: 'max' });
export const pageUrl = (lang, title) => api(lang, { titles: title, prop: 'extracts', explaintext: '1' });
export const pagesOf = j => Object.values(j?.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  .map(p => ({ title: String(p.title ?? ''), text: String(p.extract ?? '') })).filter(p => p.title);

export function infoUi({ say }) {
  const $ = id => document.getElementById(id);
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  let open = null, saved = [];
  try { saved = JSON.parse(localStorage.getItem(KEY)).filter(p => p && typeof p.title === 'string' && typeof p.text === 'string' && LANGS.includes(p.lang)); } catch { saved = []; }

  async function get(url) {
    let r;
    try { r = await fetch(url); } catch { throw new Error('No internet. You can still read your saved pages.'); }
    if (!r.ok) throw new Error(`Wikipedia answered ${r.status}. Try again shortly.`);
    return pagesOf(await r.json());
  }
  const hush = () => globalThis.speechSynthesis?.cancel();
  function read(page) {
    hush(); open = page; $('ipage').hidden = false; $('ilist').hidden = true;
    $('ititle').textContent = page.title; $('itext').textContent = page.text;
    $('ilink').href = `https://${page.lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(' ', '_'))}`;
    $('isave').textContent = saved.some(p => p.title === page.title && p.lang === page.lang) ? 'Remove saved copy' : 'Save for offline';
  }
  const back = () => { hush(); open = null; $('ipage').hidden = true; $('ilist').hidden = false; };
  function list(pages) {
    back();
    $('ilist').replaceChildren(...pages.map(p => {
      const b = make('button', { className: 'hit' });
      b.append(make('b', { textContent: p.title }), make('span', { textContent: p.text.slice(0, 110) }));
      b.onclick = async () => {
        if (p.full) return read(p);
        say('Opening…');
        try { const [page] = await get(pageUrl(p.lang, p.title)); read({ title: p.title, lang: p.lang, text: page.text.slice(0, MAX_CHARS), full: true }); say(''); }
        catch (e) { say(e.message); }
      };
      return b;
    }));
  }
  async function find() {
    const words = $('iwords').value.trim(), lang = $('ilang').value;
    if (!words) return say('Type what you want to know.');
    say('Searching…');
    try {
      const pages = (await get(searchUrl(lang, words))).map(p => ({ ...p, lang }));
      list(pages); say(pages.length ? `${pages.length} pages found. Tap one to read it.` : 'Nothing found. Try other words.');
    } catch (e) { say(e.message); }
  }

  addEventListener('simopos-pages-cleared', () => { saved = []; list([]); });
  $('ifind').onclick = find;
  $('iwords').onkeydown = e => { if (e.key === 'Enter') find(); };
  $('isaved').onclick = () => { list(saved); say(saved.length ? `${saved.length} saved page(s). These open without internet.` : 'Nothing saved yet.'); };
  $('iback').onclick = back;
  $('isave').onclick = () => {
    const had = saved.some(p => p.title === open.title && p.lang === open.lang);
    if (!had && saved.length >= MAX_PAGES) return say(`You can keep ${MAX_PAGES} pages. Remove one first.`);
    const next = had ? saved.filter(p => !(p.title === open.title && p.lang === open.lang)) : [...saved, open];
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { return say('Not saved. Storage is full or blocked.'); }
    saved = next; $('isave').textContent = had ? 'Save for offline' : 'Remove saved copy'; say(had ? 'Removed.' : 'Saved. Find it under Saved pages.');
  };
  $('ispeak').onclick = () => {
    const voice = globalThis.speechSynthesis;
    if (!voice) return say('This device cannot read aloud.');
    if (voice.speaking) return voice.cancel();
    // Long text is spoken in pieces; phones stop part way through one long piece.
    for (const piece of open.text.match(/[\s\S]{1,200}(\s|$)|[\s\S]{1,200}/g) ?? []) voice.speak(Object.assign(new SpeechSynthesisUtterance(piece), { lang: open.lang }));
  };
}
