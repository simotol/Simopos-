// The person's own look for SimoPos: colours, button shape and size. Stored on this device only.
const KEY = 'simopos-style';
export const VERSION = '19';
export const DEFAULTS = { page: '#f1e6d0', card: '#fbf5e8', accent: '#6a35e8', shape: '10', size: '40', font: '14', cols: '6', preview: '28' };
export const THEMES = {
  beige: {}, white: { page: '#f7f7f7', card: '#ffffff' }, dark: { page: '#15131a', card: '#26222f', accent: '#8b5cf6' },
  green: { page: '#e4efe0', card: '#f4faf1', accent: '#23763a' }, blue: { page: '#e0ebf7', card: '#f2f8ff', accent: '#1c5fc4' },
  pink: { page: '#f9e3ea', card: '#fff3f6', accent: '#c02667' }, gold: { page: '#14110a', card: '#262012', accent: '#c99a16' },
};
const CHOICES = { shape: ['2', '10', '24'], size: ['34', '40', '50'], font: ['12', '14', '17'], cols: ['4', '6'], preview: ['18', '28', '38'] };

/** Anything unexpected in storage falls back to the default, so a bad value cannot break the page. */
export function clean(s) {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    const v = s?.[k];
    if (typeof v === 'string' && (CHOICES[k] ? CHOICES[k].includes(v) : /^#[0-9a-f]{6}$/i.test(v))) out[k] = v;
  }
  return out;
}
/** Black or white, whichever reads better on this colour. */
export function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#1d1710' : '#ffffff';
}

export function styleUi({ say }) {
  const $ = id => document.getElementById(id);
  let now = { ...DEFAULTS };
  try { now = clean(JSON.parse(localStorage.getItem(KEY))); } catch { /* first visit */ }
  const apply = () => {
    const root = document.documentElement.style, ink = inkOn(now.page), card = inkOn(now.card);
    const set = (name, value) => root.setProperty(name, value);
    set('--bg', now.page); set('--card', now.card); set('--a', now.accent); set('--on', inkOn(now.accent));
    set('--ink', ink); set('--cardink', card);
    set('--mute', `color-mix(in srgb, ${ink} 72%, ${now.page})`); set('--line', `color-mix(in srgb, ${card} 20%, ${now.card})`);
    set('--r', `${now.shape}px`); set('--h', `${now.size}px`); set('--fs', `${now.font}px`); set('--cols', now.cols); set('--pv', `${now.preview}vh`);
    root.colorScheme = ink === '#ffffff' ? 'dark' : 'light';
    for (const k of Object.keys(DEFAULTS)) $(`y-${k}`).value = now[k];
  };
  const change = next => {
    now = clean(next); apply();
    try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { say('Could not save the style.'); }
  };
  for (const k of Object.keys(DEFAULTS)) $(`y-${k}`).onchange = e => change({ ...now, [k]: e.target.value });
  for (const b of document.querySelectorAll('[data-theme]')) b.onclick = () => change({ ...now, page: DEFAULTS.page, card: DEFAULTS.card, accent: DEFAULTS.accent, ...THEMES[b.dataset.theme] });
  $('yreset').onclick = () => { change(DEFAULTS); say('Back to the first look.'); };
  $('yversion').textContent = `SimoPos version ${VERSION}. It looks for updates each time you open it with internet.`;
  $('yupdate').onclick = async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return say('Updates work on the installed website.');
    say('Checking…');
    try {
      await reg.update();
      say(reg.installing || reg.waiting ? 'A new version is downloading. Close SimoPos and open it again.' : 'You have the latest version.');
    } catch { say('Checking needs internet.'); }
  };
  apply();
}
