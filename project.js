import { validEffect } from './effects.js';
import { validErase, TONE_NAMES } from './repair.js';
// SimoPos project model: non-destructive. Clips only reference source media; originals are never changed.
export const SCHEMA_VERSION = 5;
export const MIN_CLIP = 0.1; // seconds

export const newProject = (name = 'Untitled') => ({ schema: SCHEMA_VERSION, name, sources: {}, clips: [], texts: [], music: null, logo: null, backdrop: null, voice: null, overlay: null });
const LOOK = { brightness: 1, contrast: 1, saturation: 1, fadeIn: false, fadeOut: false, dissolve: false, zoom: 'none', key: 'none', reverse: false, tone: 'none', effect: 'none', warmth: 0, erase: 'none' };
export const REVERSE_MAX = 8; // seconds of source; phones keep these frames in memory
export const FADE = 0.5;
export const fadeLength = c => Math.min(FADE, clipDuration(c) / 2);
/** 0 (black/silent) to 1 at `into` seconds inside a clip. */
export function fadeAt(c, into) {
  const f = fadeLength(c), left = clipDuration(c) - into;
  return Math.max(0, Math.min(1, c.fadeIn ? into / f : 1, c.fadeOut ? left / f : 1));
}
export const clipDuration = c => (c.out - c.in) / c.speed;
export const totalDuration = p => p.clips.reduce((t, c) => t + clipDuration(c), 0);

function find(p, id) {
  const i = p.clips.findIndex(c => c.id === id);
  if (i < 0) throw new Error('Clip not found');
  return i;
}
const withClips = (p, clips) => ({ ...p, clips });
const nextId = p => 'c' + (p.clips.reduce((m, c) => Math.max(m, +c.id.slice(1)), 0) + 1);

export const PHOTO_SECONDS = 3, PHOTO_MAX = 600;
const photoSource = ({ name, width, height }) => ({ name, width, height, kind: 'image', duration: PHOTO_MAX, hasAudio: false });
const newClip = (p, source, out) => ({ id: nextId(p), source, in: 0, out, speed: 1, rotate: 0, flip: false, volume: 1, ...LOOK });
export function addPhoto(p, id, meta) {
  return { ...p, sources: { ...p.sources, [id]: photoSource(meta) }, clips: [...p.clips, newClip(p, id, PHOTO_SECONDS)] };
}
/** Holds the frame at time t as a still, keeping that clip's look. */
export function freezeFrame(p, id, meta, t) {
  const at = locate(p, t);
  if (!at) throw new Error('Nothing to freeze');
  const { clip: c, sourceTime: s } = at;
  const inside = s - c.in >= MIN_CLIP && c.out - s >= MIN_CLIP;
  const q = inside ? split(p, t) : p;
  const index = inside || s - c.in >= MIN_CLIP ? at.index + 1 : at.index;
  const still = { ...newClip(q, id, 2), rotate: c.rotate, flip: c.flip, brightness: c.brightness, contrast: c.contrast, saturation: c.saturation };
  const clips = [...q.clips];
  clips.splice(index, 0, still);
  return { ...q, sources: { ...q.sources, [id]: photoSource(meta) }, clips };
}
export function addSource(p, id, { name, duration, width, height, hasAudio = true }) {
  if (!(duration >= MIN_CLIP) || !Number.isFinite(duration)) throw new Error('Video has no usable duration');
  const sources = { ...p.sources, [id]: { name, duration, width, height, hasAudio } };
  const clip = newClip(p, id, duration);
  return { ...p, sources, clips: [...p.clips, clip] };
}

/** Which clip is at timeline time t, and where inside its source. */
export function locate(p, t) {
  let start = 0;
  for (let i = 0; i < p.clips.length; i++) {
    const c = p.clips[i], d = clipDuration(c);
    if (t < start + d || i === p.clips.length - 1) {
      const into = Math.min(Math.max(t - start, 0), d);
      return { index: i, clip: c, start, sourceTime: c.in + into * c.speed };
    }
    start += d;
  }
  return null;
}

export function split(p, t) {
  const at = locate(p, t);
  if (!at) throw new Error('Nothing to split');
  const { clip: c, index } = at;
  const s = c.reverse ? c.out - (at.sourceTime - c.in) : at.sourceTime;
  if (s - c.in < MIN_CLIP || c.out - s < MIN_CLIP) throw new Error('Move away from the edge of the clip to split');
  const clips = [...p.clips];
  const [first, second] = c.reverse ? [{ in: s }, { out: s }] : [{ out: s }, { in: s }];
  clips.splice(index, 1, { ...c, ...first, fadeOut: false }, { ...c, ...second, id: nextId(p), fadeIn: false, dissolve: false });
  return withClips(p, clips);
}

export function trim(p, id, inPoint, outPoint) {
  const i = find(p, id), c = p.clips[i];
  const a = Math.max(0, inPoint), b = Math.min(p.sources[c.source].duration, outPoint);
  if (!(b - a >= MIN_CLIP)) throw new Error('Clip would be too short');
  const clips = [...p.clips];
  clips[i] = { ...c, in: a, out: b };
  return withClips(p, clips);
}

export const remove = (p, id) => { find(p, id); return withClips(p, p.clips.filter(c => c.id !== id)); };

export function move(p, id, delta) {
  const i = find(p, id), j = Math.min(Math.max(i + delta, 0), p.clips.length - 1);
  const clips = [...p.clips];
  clips.splice(j, 0, clips.splice(i, 1)[0]);
  return withClips(p, clips);
}

export function duplicate(p, id) {
  const i = find(p, id), clips = [...p.clips];
  clips.splice(i + 1, 0, { ...p.clips[i], id: nextId(p) });
  return withClips(p, clips);
}

const RULES = {
  speed: v => Number.isFinite(v) && v >= 0.25 && v <= 4,
  rotate: v => [0, 90, 180, 270].includes(v),
  flip: v => typeof v === 'boolean',
  volume: v => Number.isFinite(v) && v >= 0 && v <= 2,
  reverse: v => typeof v === 'boolean',
  effect: validEffect,
  warmth: v => Number.isFinite(v) && v >= -1 && v <= 1,
  tone: v => TONE_NAMES.includes(v),
  erase: validErase,
  brightness: v => Number.isFinite(v) && v >= 0.5 && v <= 1.5,
  contrast: v => Number.isFinite(v) && v >= 0.5 && v <= 1.5,
  saturation: v => Number.isFinite(v) && v >= 0 && v <= 2,
  fadeIn: v => typeof v === 'boolean',
  fadeOut: v => typeof v === 'boolean',
  dissolve: v => typeof v === 'boolean',
  zoom: v => ['none', 'in', 'out'].includes(v),
  key: v => ['none', 'green', 'blue'].includes(v),
};

const TEXT_RULES = {
  text: v => typeof v === 'string' && v.trim().length > 0 && v.length <= 200,
  start: v => Number.isFinite(v) && v >= 0,
  end: v => Number.isFinite(v) && v > 0,
  position: v => ['top', 'middle', 'bottom'].includes(v),
  style: v => ['outline', 'box', 'title', 'sticker'].includes(v),
};
function checkText(t) {
  for (const [k, ok] of Object.entries(TEXT_RULES)) if (!ok(t[k])) throw new Error(k === 'text' ? 'Type some text first (up to 200 letters)' : `Invalid ${k}`);
  if (t.end - t.start < MIN_CLIP) throw new Error('Text must end after it starts');
  return t;
}
export function addText(p, { text, start, position = 'bottom', style = 'outline', end = start + 3 }) {
  const id = 't' + (p.texts.reduce((m, t) => Math.max(m, +t.id.slice(1)), 0) + 1);
  return { ...p, texts: [...p.texts, checkText({ id, text, start, end, position, style })] };
}
export function updateText(p, id, props) {
  if (!p.texts.some(t => t.id === id)) throw new Error('Text not found');
  if (Object.keys(props).some(k => !Object.hasOwn(TEXT_RULES, k))) throw new Error('Invalid property');
  return { ...p, texts: p.texts.map(t => t.id === id ? checkText({ ...t, ...props }) : t) };
}
export const removeText = (p, id) => ({ ...p, texts: p.texts.filter(t => t.id !== id) });

const validMusic = m => m === null || (typeof m.source === 'string' && typeof m.name === 'string' &&
  m.duration >= MIN_CLIP && Number.isFinite(m.duration) && m.volume >= 0 && m.volume <= 1);
/** One background track, looped to the video length. Pass null to remove it. */
export function setMusic(p, music) {
  if (!validMusic(music)) throw new Error('This audio file cannot be used');
  return { ...p, music };
}

const CORNERS = ['tl', 'tr', 'bl', 'br'];
const validPicture = x => x === null || (typeof x.source === 'string' && typeof x.name === 'string');
/** A logo shown over the whole video. Pass null to remove. */
export function setLogo(p, logo) {
  if (!validPicture(logo) || (logo && !CORNERS.includes(logo.corner))) throw new Error('Invalid logo');
  return { ...p, logo };
}
/** Picture shown behind green or blue screen clips. Pass null for black. */
export function setBackdrop(p, backdrop) {
  if (!validPicture(backdrop)) throw new Error('Invalid background');
  return { ...p, backdrop };
}
/** 0..1 opacity for a pixel: 0 removes it. */
export function keyAlpha(r, g, b, key) {
  const spill = key === 'green' ? g - Math.max(r, b) : b - Math.max(r, g);
  return Math.max(0, Math.min(1, (60 - spill) / 40));
}

const inRange = (v, a, b) => Number.isFinite(v) && v >= a && v <= b;
const validVoice = v => v === null || (typeof v.source === 'string' && typeof v.name === 'string' &&
  v.duration >= MIN_CLIP && Number.isFinite(v.duration) && inRange(v.start, 0, 1e6) && inRange(v.volume, 0, 2));
/** A voice-over that starts at a chosen time. Pass null to remove. */
export function setVoice(p, voice) {
  if (!validVoice(voice)) throw new Error('Invalid voice-over');
  return { ...p, voice };
}
const validSpot = k => k && inRange(k.x, 0, 1) && inRange(k.y, 0, 1) && inRange(k.size, 0.1, 1);
const validOverlay = o => o === null || (typeof o.source === 'string' && typeof o.name === 'string' && ['image', 'video'].includes(o.kind) &&
  inRange(o.start, 0, 1e6) && o.end > o.start && ['square', 'rounded', 'circle'].includes(o.shape) && validSpot(o.from) && validSpot(o.to) &&
  (o.path === undefined || (Array.isArray(o.path) && o.path.length > 0 && o.path.length <= 2000 &&
    o.path.every(k => inRange(k.t, 0, 1e6) && inRange(k.x, 0, 1) && inRange(k.y, 0, 1)))));
/** A second picture or video layer. It moves from keyframe `from` to keyframe `to`. */
export function setOverlay(p, overlay) {
  if (!validOverlay(overlay)) throw new Error('Invalid layer: check that it ends after it starts');
  return { ...p, overlay };
}
/** Position and size of the layer at time t (x and y are the centre, 0..1), or null when hidden. */
export function overlayAt(o, t) {
  if (!o || t < o.start || t > o.end) return null;
  const k = (t - o.start) / (o.end - o.start), mix = key => o.from[key] + (o.to[key] - o.from[key]) * k;
  const path = o.path;
  if (path) { // tracked positions replace the straight move
    const i = path.findIndex(q => q.t >= t), b = i < 0 ? path.at(-1) : path[i], a = i > 0 ? path[i - 1] : b;
    const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, size: mix('size') };
  }
  return { x: mix('x'), y: mix('y'), size: mix('size') };
}

/** Upgrades projects saved by earlier versions. */
export function migrate(p) {
  if (![1, 2, 3, 4].includes(p?.schema) || !Array.isArray(p.clips)) return p;
  return { texts: [], music: null, logo: null, backdrop: null, voice: null, overlay: null, ...p, schema: SCHEMA_VERSION, clips: p.clips.map(c => ({ ...LOOK, ...c })) };
}
export function setProps(p, id, props) {
  const i = find(p, id);
  for (const [k, v] of Object.entries(props))
    if (!Object.hasOwn(RULES, k) || !RULES[k](v)) throw new Error(`Invalid ${k}`);
  const clips = [...p.clips];
  clips[i] = { ...p.clips[i], ...props };
  if (clips[i].reverse && clips[i].out - clips[i].in > REVERSE_MAX) throw new Error(`Reverse works on clips up to ${REVERSE_MAX} seconds. Split or trim first.`);
  return withClips(p, clips);
}

/** Throws on a corrupted or incompatible saved project. */
export function validate(p) {
  const bad = why => { throw new Error('Damaged project: ' + why); };
  if (!p || p.schema !== SCHEMA_VERSION) bad('unknown version');
  if (!p.sources || !Array.isArray(p.clips)) bad('missing data');
  const seen = new Set();
  for (const c of p.clips) {
    const s = Object.hasOwn(p.sources, c.source) && p.sources[c.source];
    if (!s) bad('missing source');
    if (!/^c\d+$/.test(c.id) || seen.has(c.id)) bad('bad clip id');
    seen.add(c.id);
    if (!(c.in >= 0 && c.out <= s.duration && c.out - c.in >= MIN_CLIP - 1e-9)) bad('bad trim');
    for (const k of Object.keys(RULES)) if (!RULES[k](c[k])) bad('bad ' + k);
  }
  if (!Array.isArray(p.texts) || p.music === undefined || !validMusic(p.music)) bad('bad text or music');
  if (p.logo === undefined || p.backdrop === undefined || !validPicture(p.logo) || !validPicture(p.backdrop) || (p.logo && !CORNERS.includes(p.logo.corner))) bad('bad picture');
  if (p.voice === undefined || p.overlay === undefined || !validVoice(p.voice) || !validOverlay(p.overlay)) bad('bad voice or layer');
  for (const t of p.texts) { if (!/^t\d+$/.test(t.id)) bad('bad text id'); checkText(t); }
  return p;
}
