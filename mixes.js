// Effect mixes: stack up to three effects, save them, and swap them as small JSON "packs" (data only, never code).
import { EFFECT_GROUPS, partsOf, validEffect } from './effects.js';
const KEY = 'simopos-mixes', LIMIT = 200;

/** Keeps only well-formed mixes from anything read from a file or storage. */
export function cleanMixes(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(m => m && typeof m.name === 'string' && m.name.trim() && m.effect !== 'none' && validEffect(m.effect))
    .map(m => ({ name: m.name.trim().slice(0, 40), effect: m.effect })).slice(0, LIMIT);
}
/** Newest wins when two mixes have the same name. */
export const merge = (old, added) => [...new Map([...old, ...added].map(m => [m.name, m])).values()].slice(-LIMIT);

export function mixUi({ say, saveFile, share, apply }) {
  const $ = id => document.getElementById(id);
  const slots = [$('effect'), $('effect2'), $('effect3')];
  let mixes = [];
  try { mixes = cleanMixes(JSON.parse(localStorage.getItem(KEY))); } catch { /* none saved yet */ }
  for (const select of slots.slice(1))
    for (const [name, list] of EFFECT_GROUPS) {
      const group = Object.assign(document.createElement('optgroup'), { label: name });
      group.append(...list.map(([id, label]) => new Option(label, id)));
      select.append(group);
    }
  const chosen = () => slots.map(s => s.value).filter(v => v !== 'none').join('+') || 'none';
  const draw = () => {
    $('mymix').replaceChildren(new Option(`My effects (${mixes.length})`, ''), ...mixes.map(m => new Option(m.name, m.name)));
    $('mixshare').disabled = !mixes.length;
  };
  const keep = next => {
    mixes = next; draw();
    try { localStorage.setItem(KEY, JSON.stringify(mixes)); } catch { say('Could not save. Storage may be full or blocked.'); }
  };
  const show = (effect, disabled) => {
    const parts = partsOf(effect);
    slots.forEach((s, i) => { s.value = parts[i] ?? 'none'; s.disabled = disabled; });
    $('mymix').disabled = $('mixsave').disabled = disabled;
  };
  for (const s of slots) s.onchange = () => apply(chosen());
  $('mymix').onchange = () => {
    const m = mixes.find(x => x.name === $('mymix').value);
    if (!m) return;
    apply(m.effect); say(`Using "${m.name}". Tap Play to see it.`);
    $('mixname').value = m.name; $('mymix').value = m.name;
  };
  $('mixsave').onclick = () => {
    const effect = chosen();
    if (effect === 'none') return say('Choose an effect first.');
    const name = $('mixname').value.trim().slice(0, 40) || `My effect ${mixes.length + 1}`;
    keep(merge(mixes, [{ name, effect }])); say(`Saved "${name}".`);
  };
  $('mixdel').onclick = () => {
    const name = $('mymix').value;
    if (!name) return say('Choose one in My effects first.');
    if (confirm(`Delete "${name}"?`)) { keep(mixes.filter(m => m.name !== name)); say('Deleted.'); }
  };
  // Sent as .txt because phones refuse to share .json files.
  $('mixshare').onclick = () => share({ say, saveFile }, 'simopos-effects.txt', new Blob([JSON.stringify({ simopos: 'effects', mixes })], { type: 'text/plain' }));
  $('mixfile').onchange = async () => {
    const file = $('mixfile').files[0]; $('mixfile').value = '';
    if (!file) return;
    try {
      if (file.size > 100_000) throw new Error('too big');
      const data = JSON.parse(await file.text()), found = data?.simopos === 'effects' ? cleanMixes(data.mixes) : [];
      if (!found.length) throw new Error('empty');
      keep(merge(mixes, found)); say(`Added ${found.length} effect(s). Find them in My effects.`);
    } catch { say('That is not a SimoPos effect pack.'); }
  };
  draw();
  return { show };
}
