import { EFFECTS } from './effects.js';
import { askAnything } from './ask.js';
// AI helper. Uses the person's own Google Gemini key, kept only in this browser.
// It can chat, and propose edits that run only after the person taps Apply.
const $ = id => document.getElementById(id);
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const PREFER = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const STORE = 'simopos-gemini-key';

const options = id => [...$(id).options].map(o => o.value);
const fire = (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
const eachClip = async fn => { // most looks belong to one clip, so visit them all
  for (let i = 0; i < document.querySelectorAll('#line button').length; i++) { document.querySelectorAll('#line button')[i].click(); await fn(); }
};
const choose = (id, value) => { if (!options(id).includes(value)) throw new Error(`no such choice: ${value}`); fire($(id), value); };

// The only things the AI is able to do. Anything else it asks for is ignored.
export const ACTIONS = {
  caption: { help: '{"do":"caption","text":"...","at":seconds,"position":"top|middle|bottom","style":"outline|box|title|sticker"}', needsClip: true,
    say: a => `Add caption “${a.text}” at ${a.at ?? 0} s`,
    run: a => {
      fire($('seek'), Math.max(0, +a.at || 0)); $('words').value = String(a.text).slice(0, 200);
      if (options('pos').includes(a.position)) $('pos').value = a.position;
      if (options('tstyle').includes(a.style)) $('tstyle').value = a.style;
      $('tadd').click();
    } },
  music: { help: '{"do":"music","style":"happy|calm|dramatic|dance"}', needsClip: true, say: a => `Add ${a.style} music`,
    run: a => { choose('style', a.style); $('usemusic').click(); } },
  effect: { help: `{"do":"effect","name":"${EFFECTS.join('|')}"}`, needsClip: true, say: a => `Effect: ${a.name}`,
    run: a => eachClip(() => choose('effect', a.name)) },
  zoom: { help: '{"do":"zoom","way":"none|in|out"}', needsClip: true, say: a => `Slow zoom: ${a.way}`, run: a => eachClip(() => choose('zoom', a.way)) },
  colour: { help: '{"do":"colour","brightness":0.5-1.5,"contrast":0.5-1.5,"saturation":0-2,"warmth":-1 to 1}', needsClip: true, say: () => 'Adjust colour',
    run: a => eachClip(() => { for (const k of ['brightness', 'contrast', 'saturation', 'warmth']) if (Number.isFinite(a[k])) fire($(k), a[k]); }) },
  shape: { help: '{"do":"shape","ratio":"16:9|9:16|1:1"}', say: a => `Video shape ${a.ratio}`, run: a => choose('ratio', a.ratio) },
  findFree: { help: '{"do":"findFree","words":"...","kind":"video|audio"}', say: a => `Search free ${a.kind}: ${a.words}`,
    run: a => { document.querySelector('[data-tab=lib]').click(); $('lwords').value = String(a.words).slice(0, 60); choose('lkind', a.kind === 'audio' ? 'audio' : 'video'); $('lfind').click(); } },
};

export function parseAnswer(text) {
  let j;
  try { j = JSON.parse(text.replace(/^```(json)?|```$/g, '').trim()); } catch { return { reply: text, actions: [] }; }
  return { reply: String(j.reply ?? ''), actions: (Array.isArray(j.actions) ? j.actions : []).filter(a => Object.hasOwn(ACTIONS, a?.do)).slice(0, 12) };
}

export function agentUi({ say }) {
  const history = [];
  let model, busy = false;
  const key = () => { try { return localStorage.getItem(STORE) ?? $('akey').value.trim(); } catch { return $('akey').value.trim(); } };
  const setup = () => { const has = !!key(); $('asetup').hidden = has; $('achat').hidden = !has; };

  async function call(path, body) {
    let r;
    try { r = await fetch(`${BASE}/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-goog-api-key': key(), 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); }
    catch { throw new Error('The AI needs internet.'); }
    if (r.ok) return r.json();
    const why = (await r.json().catch(() => ({}))).error?.message ?? '';
    if (r.status === 429) throw new Error('You reached the free limit. Try again later.');
    if (/api key/i.test(why) || r.status === 401 || r.status === 403) throw new Error('Google refused the key. Check it, or remove it and paste again.');
    throw new Error(why.slice(0, 140) || `Google answered ${r.status}`);
  }
  const models = async () => ((await call('models?pageSize=200')).models ?? [])
    .filter(m => m.supportedGenerationMethods?.includes('generateContent')).map(m => m.name.replace('models/', ''));
  async function pickModel() { // names change over time, so ask Google what this key can use
    const names = await models();
    const found = PREFER.find(n => names.includes(n)) ?? names.filter(n => /^gemini-[\d.]+-flash(-lite)?$/.test(n)).sort().pop();
    if (!found) throw new Error('This key has no suitable model.');
    return found;
  }
  const bubble = (who, text) => {
    const p = Object.assign(document.createElement('p'), { className: `msg-${who}`, textContent: text });
    $('alog').append(p); p.scrollIntoView({ block: 'nearest' });
    return p;
  };

  async function ask(text) {
    if (busy || !text) return;
    busy = true; bubble('me', text); $('atext').value = ''; const wait = bubble('ai', 'Thinking…');
    const state = { clips: document.querySelectorAll('#line button').length, time: $('time').textContent, captions: $('texts').textContent.slice(0, 500), shape: $('ratio').value };
    const system = `You are the helper inside SimoPos, a phone video editor. Be short, practical and honest. You cannot see or hear the media, and cannot make video or pictures.
Answer as JSON {"reply":"...","actions":[...]}. Use actions only when the person wants the edit made. Allowed actions:\n${Object.values(ACTIONS).map(a => a.help).join('\n')}
Current project: ${JSON.stringify(state)}`;
    history.push({ role: 'user', parts: [{ text }] });
    try {
      model ??= await pickModel();
      const j = await call(`models/${model}:generateContent`, { systemInstruction: { parts: [{ text: system }] }, contents: history.slice(-10), generationConfig: { responseMimeType: 'application/json' } });
      const raw = j.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text ?? '').join('') ?? '';
      if (!raw) throw new Error('No answer came back. Try saying it another way.');
      history.push({ role: 'model', parts: [{ text: raw }] });
      const { reply, actions } = parseAnswer(raw);
      wait.textContent = reply || 'Here is what I can do:';
      if (actions.length) offer(actions);
    } catch (e) { history.pop(); wait.textContent = e.message; model = undefined; }
    busy = false;
  }

  const talk = [];
  async function askWorld(text) {
    if (busy || !text) return;
    busy = true; bubble('me', text); $('atext').value = ''; const wait = bubble('ai', 'Looking…');
    talk.push({ role: 'user', parts: [{ text }] });
    try {
      const r = await askAnything({ call, models, model: async () => (model ??= await pickModel()) }, talk);
      talk.push({ role: 'model', parts: [{ text: r.text }] });
      wait.textContent = r.text + (r.searched ? '' : '\n\n(Not searched on the web. This may be old or wrong. Tap “Open in Google” to check.)');
      for (const s of r.sources) $('alog').append(Object.assign(document.createElement('a'), { className: 'src', href: s.url, textContent: s.title, target: '_blank', rel: 'noopener noreferrer' }));
      if (r.widget) { // Google's own search chips, shut in a frame that cannot run scripts
        const f = Object.assign(document.createElement('iframe'), { className: 'chips', title: 'Related Google searches', srcdoc: r.widget });
        f.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox'); $('alog').append(f);
      }
    } catch (e) { talk.pop(); wait.textContent = e.message; model = undefined; }
    busy = false;
  }

  function offer(actions) {
    bubble('ai', actions.map(a => `• ${ACTIONS[a.do].say(a)}`).join('\n'));
    const go = Object.assign(document.createElement('button'), { className: 'pri', textContent: 'Apply these edits' });
    $('alog').append(go);
    go.onclick = async () => {
      if (actions.some(a => ACTIONS[a.do].needsClip) && !document.querySelector('#line button')) return say('Add a video or photo first, then tap Apply.');
      go.disabled = true;
      let failed = 0;
      for (const a of actions) {
        try { await ACTIONS[a.do].run(a); await new Promise(ok => setTimeout(ok, 250)); } catch { failed++; }
      }
      go.textContent = failed ? `Done, but ${failed} could not be applied` : 'Applied. Use Undo if you do not like it.';
    };
  }

  $('asave').onclick = () => {
    const k = $('akey').value.trim();
    if (k.length < 20) return say('That does not look like a key.');
    try { localStorage.setItem(STORE, k); } catch { say('Kept only until you close the app.'); }
    setup(); say('Key saved on this phone.');
  };
  $('aforget').onclick = () => { try { localStorage.removeItem(STORE); } catch {} $('akey').value = ''; model = undefined; history.length = talk.length = 0; $('alog').replaceChildren(); setup(); };
  $('aworld').onclick = () => askWorld($('atext').value.trim());
  $('agoogle').onclick = () => {
    const q = $('gtext').value.trim() || $('atext').value.trim();
    if (!q) return say('Type what you want to search first.');
    window.open(`https://www.google.com/search?q=${encodeURIComponent(q)}`, '_blank', 'noopener,noreferrer');
  };
  $('anew').onclick = () => { history.length = talk.length = 0; $('alog').replaceChildren(); say('New chat.'); };
  $('asend').onclick = () => ask($('atext').value.trim());
  for (const b of document.querySelectorAll('[data-ask]')) b.onclick = () => ask(b.dataset.ask);
  setup();
}
