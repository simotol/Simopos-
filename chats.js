// Saved AI chats, kept only on this device. With a password they are encrypted by the browser's
// own Web Crypto (PBKDF2 + AES-GCM). There is no recovery: a forgotten password means the chats are lost.
const KEY = 'simopos-chats', MAX = 100, ROUNDS = 600000;
const b64 = bytes => { let s = ''; for (const x of new Uint8Array(bytes)) s += String.fromCharCode(x); return btoa(s); };
const raw = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

export async function keyFrom(password, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(key, salt, chats) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(chats)));
  return { salt: b64(salt), iv: b64(iv), data: b64(data) };
}
/** Throws if the password is wrong or the stored data was changed. */
export async function unseal(password, box) {
  const salt = raw(box.salt), key = await keyFrom(password, salt);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(box.iv) }, key, raw(box.data));
  return { key, salt, chats: JSON.parse(new TextDecoder().decode(plain)) };
}
export const sizeText = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

export function chatsUi({ say }) {
  const $ = id => document.getElementById(id);
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const stored = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  let lock = null, chats = stored()?.chats ?? [];
  const locked = () => !lock && !!stored()?.data;

  async function keep(next, using = lock) {
    const value = using ? await seal(using.key, using.salt, next) : { chats: next };
    try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { say('Not saved. Storage is full or blocked.'); return false; }
    chats = next; lock = using; return true;
  }
  async function draw() {
    const shut = locked();
    $('clist').replaceChildren(...(shut ? [] : [...chats].reverse().map(c => {
      const row = make('div', { className: 'item' }), title = make('span', { textContent: `${c.title} · ${c.date}` });
      const view = make('button', { textContent: 'Open' }), del = make('button', { textContent: '✕', ariaLabel: 'Delete chat' });
      view.onclick = () => {
        $('alog').replaceChildren(...c.lines.map(l => make('p', { className: `msg-${l.who === 'me' ? 'me' : 'ai'}`, textContent: l.text })));
        $('achat').hidden = false;
      };
      del.onclick = async () => { if (confirm('Delete this chat?') && await keep(chats.filter(x => x !== c))) { draw(); say('Chat deleted.'); } };
      row.append(title, view, del); return row;
    })));
    $('cunlock').hidden = !shut;
    $('clockit').textContent = shut ? '' : lock ? 'Remove password' : 'Lock with password';
    $('clockit').hidden = shut;
    const used = (stored() ? localStorage.getItem(KEY).length : 0), pages = (localStorage.getItem('simopos-pages') ?? '').length;
    let all = '';
    try { const e = await navigator.storage.estimate(); all = ` All of SimoPos, with downloads: ${sizeText(e.usage)}.`; } catch { /* not every browser tells */ }
    $('cspace').textContent = `${shut ? 'Chats are locked.' : `${chats.length} saved chat(s).`} Chats use ${sizeText(used)}, saved Info pages ${sizeText(pages)}.${all}`;
  }

  $('csave').onclick = async () => {
    if (locked()) return say('Unlock your chats first.');
    const lines = [...$('alog').querySelectorAll('p')].map(p => ({ who: p.className === 'msg-me' ? 'me' : 'ai', text: p.textContent }));
    if (!lines.length) return say('There is no chat to save yet.');
    if (chats.length >= MAX) return say(`You have ${MAX} chats. Delete some first.`);
    const title = (lines.find(l => l.who === 'me') ?? lines[0]).text.slice(0, 40);
    if (await keep([...chats, { title, date: new Date().toLocaleDateString(), lines }])) { draw(); say('Chat saved.'); }
  };
  $('cshow').onclick = () => { $('cbox').hidden = !$('cbox').hidden; draw(); };
  $('cwipe').onclick = () => {
    if (!confirm('Delete ALL saved chats? This cannot be undone.')) return;
    localStorage.removeItem(KEY); chats = []; lock = null; $('alog').replaceChildren(); draw(); say('All chats deleted.');
  };
  $('cpages').onclick = () => {
    if (!confirm('Delete all saved Info pages?')) return;
    localStorage.removeItem('simopos-pages'); dispatchEvent(new Event('simopos-pages-cleared')); draw(); say('Saved pages deleted.');
  };
  $('clockit').onclick = async () => {
    if (lock) {
      if (confirm('Remove the password? Chats will be readable by anyone using this phone.') && await keep(chats, null)) { draw(); say('Password removed.'); }
      return;
    }
    const word = $('cpass').value;
    if (word.length < 8) return say('Type a password of at least 8 characters in the box, then tap Lock.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    if (await keep(chats, { salt, key: await keyFrom(word, salt) })) { $('cpass').value = ''; draw(); say('Chats locked. Remember the password: it cannot be recovered.'); }
  };
  $('cunlock').onclick = async () => {
    say('Checking…');
    try {
      const open = await unseal($('cpass').value, stored());
      lock = { key: open.key, salt: open.salt }; chats = open.chats; $('cpass').value = ''; draw(); say('Unlocked until you close SimoPos.');
    } catch { say('Wrong password.'); }
  };
}
