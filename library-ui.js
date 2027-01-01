import * as L from './library.js';

const $ = id => document.getElementById(id);
const make = (tag, props) => Object.assign(document.createElement(tag), props);
const mb = n => `${(n / 1e6).toFixed(1)} MB`;

export function libraryUi({ say, addToProject, saveFile }) {
  let found = [], next, busy = false, query;
  const picked = new Set();
  let playing; // one preview at a time, shown under its row

  function stopWatching() {
    if (!playing) return;
    playing.player.pause(); playing.player.removeAttribute('src'); playing.player.load(); playing.player.remove();
    if (playing.local) URL.revokeObjectURL(playing.local);
    playing = null;
  }
  function watchButton(name, kind, source) {
    const b = make('button', { textContent: '▶' });
    b.setAttribute('aria-label', `Watch ${name}`);
    b.onclick = async () => {
      const same = playing?.button === b;
      stopWatching();
      if (same) return;
      const got = await source(), local = typeof got === 'string' ? null : URL.createObjectURL(got);
      const player = make(kind, { controls: true, autoplay: true, className: 'peek', playsInline: true });
      player.onerror = () => say(navigator.onLine ? 'This file will not play on this phone.' : 'You are offline. Only downloaded files can be watched.');
      player.src = local ?? got;
      playing = { button: b, player, local };
      b.closest('.item').after(player);
    };
    return b;
  }

  function showFound() {
    stopWatching();
    $('found').replaceChildren(...found.map(x => {
      const box = make('input', { type: 'checkbox', checked: picked.has(x.url) });
      box.onchange = () => { box.checked ? picked.add(x.url) : picked.delete(x.url); count(); };
      const label = make('label', { className: 'pick' });
      const note = x.size > L.BIG ? ' · very big' : '';
      label.append(box, make('span', { textContent: `${x.name} · ${mb(x.size)} · ${x.licence}${note}` }));
      const row = make('div', { className: 'item' });
      row.append(label, watchButton(x.name, query[1], () => x.url));
      return row;
    }));
    $('findbar').hidden = !found.length;
    $('lmore').disabled = next === undefined;
    count();
  }
  const count = () => { $('lget').textContent = `Download selected (${picked.size})`; $('lget').disabled = busy || !picked.size; };

  async function showSaved() {
    const items = (await L.list()).sort((a, b) => b.added - a.added);
    if (playing && $('saved').contains(playing.button)) stopWatching();
    $('lcount').textContent = items.length ? `${items.length} saved on this device (works offline)` : 'Nothing downloaded yet.';
    $('saved').replaceChildren(...items.map(x => {
      const row = make('div', { className: 'item' });
      const use = make('button', { textContent: 'Use' }), save = make('button', { textContent: 'Save' }), del = make('button', { textContent: '✕' });
      use.setAttribute('aria-label', `Add ${x.name} to project`); del.setAttribute('aria-label', `Delete ${x.name}`);
      use.onclick = async () => addToProject(new File([await L.file(x.id)], x.name, { type: x.type }));
      save.onclick = async () => saveFile(x.name, await L.file(x.id));
      del.onclick = async () => { await L.remove(x.id); showSaved(); };
      const about = [mb(x.size), x.licence, x.author].filter(Boolean).join(' · ');
      row.append(make('span', { textContent: `${x.name} · ${about}` }), watchButton(x.name, x.type.startsWith('audio/') ? 'audio' : 'video', () => L.file(x.id)), use, save, del);
      return row;
    }));
  }

  async function get(wanted) {
    if (busy || !wanted.length) return;
    busy = true; count(); $('lpaste').disabled = true;
    say(`Downloading 0 of ${Math.min(wanted.length, L.MAX_BATCH)}…`);
    try {
      const { saved, failed } = await L.download(wanted, (n, of) => { say(`Downloading ${n} of ${of}…`); if (n % 5 === 0) showSaved(); });
      say(`Saved ${saved}.` + (failed.length ? ` ${failed.length} failed: ${failed[0].name} (${failed[0].why}).` : ''));
      picked.clear();
    } catch (e) { say('Download stopped: ' + e.message); }
    busy = false; $('lpaste').disabled = false; showFound(); showSaved();
  }

  async function find(more) {
    if (!more) { query = [$('lwords').value.trim(), $('lkind').value]; if (!query[0]) return say('Type what to search for.'); found = []; next = 0; picked.clear(); }
    say('Searching…');
    try {
      const r = await L.search(...query, next);
      found.push(...r.items.filter(x => !found.some(y => y.url === x.url))); next = r.next;
      say(found.length ? `${found.length} found. Tick the ones you want.` : 'Nothing found. Try other words.');
    } catch (e) { say(navigator.onLine ? e.message : 'You are offline. Search needs internet.'); }
    showFound();
  }

  $('lfind').onclick = () => find(false);
  $('lmore').onclick = () => find(true);
  $('lall').onclick = () => { for (const x of found) picked.add(x.url); showFound(); };
  $('lget').onclick = async () => {
    let items = found.filter(x => picked.has(x.url));
    const height = +$('lsize').value;
    if (height && query[1] === 'video') { say('Looking for smaller copies…'); items = await L.smaller(items, height); }
    const total = items.reduce((n, x) => n + (x.size ?? 0), 0);
    if (total > L.BIG && !confirm(`This is about ${mb(total)}. Download anyway?`)) return say('Not downloaded.');
    get(items);
  };
  $('lpaste').onclick = () => { const items = L.fromLinks($('llinks').value); if (!items.length) return say('Paste at least one link.'); get(items); };
  showSaved().catch(() => say('This browser is not letting SimoPos store downloads.'));
}
