// Pure helpers: silence detection, captions files, WAV/ZIP writing, auto colour.
import { split, clipDuration, MIN_CLIP } from './project.js';

/** Loud parts of [from, to] (seconds), with a little padding so words are not clipped. */
export function loudRanges(samples, rate, from, to, { threshold = 0.02, minSilence = 0.6, pad = 0.15 } = {}) {
  const step = Math.round(rate * 0.05), ranges = [];
  for (let i = Math.floor(from * rate); i < Math.min(samples.length, Math.ceil(to * rate)); i += step) {
    let sum = 0, n = 0;
    for (let j = i; j < Math.min(i + step, samples.length); j++, n++) sum += samples[j] ** 2;
    if (Math.sqrt(sum / n) < threshold) continue;
    const a = Math.max(from, i / rate - pad), b = Math.min(to, (i + n) / rate + pad), last = ranges.at(-1);
    if (last && a - last[1] < minSilence) last[1] = b; else ranges.push([a, b]);
  }
  return ranges.filter(([a, b]) => b - a >= MIN_CLIP);
}
/** Replaces one clip with only the given source ranges. */
export function keepRanges(p, id, ranges) {
  const i = p.clips.findIndex(c => c.id === id), c = p.clips[i];
  if (!c || c.reverse) throw new Error('Choose a clip that is not reversed');
  if (!ranges.length) throw new Error('The whole clip is quiet, so nothing was changed');
  let n = p.clips.reduce((m, x) => Math.max(m, +x.id.slice(1)), 0);
  const parts = ranges.map(([a, b], k) => ({ ...c, id: k ? 'c' + ++n : c.id, in: a, out: b,
    fadeIn: k === 0 && c.fadeIn, dissolve: k === 0 && c.dissolve, fadeOut: k === ranges.length - 1 && c.fadeOut }));
  return { ...p, clips: [...p.clips.slice(0, i), ...parts, ...p.clips.slice(i + 1)] };
}
/** Splits one clip at the given source times. */
export function splitAtSources(p, id, times) {
  let q = p, current = id;
  for (const s of times) {
    const i = q.clips.findIndex(c => c.id === current), c = q.clips[i];
    if (c.reverse || s - c.in < MIN_CLIP || c.out - s < MIN_CLIP) continue;
    const start = q.clips.slice(0, i).reduce((t, x) => t + clipDuration(x), 0);
    q = split(q, start + (s - c.in) / c.speed);
    current = q.clips[i + 1].id;
  }
  if (q === p) throw new Error('No scene changes were found in this clip');
  return q;
}
/** Brightness and contrast that stretch the dark-to-light range of a frame. */
export function autoLevels(luma) {
  const s = [...luma].sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.02)], hi = s[Math.floor(s.length * 0.98)];
  const clamp = v => Math.round(Math.min(1.5, Math.max(0.5, v)) * 20) / 20;
  const gain = 235 / Math.max(40, hi - lo), brightness = clamp(128 / Math.max(1, (hi + lo) / 2));
  return { brightness, contrast: clamp(gain / brightness) };
}
const stamp = t => { const ms = Math.round(t * 1000), two = v => String(Math.floor(v)).padStart(2, '0'); return `${two(ms / 3600000)}:${two(ms / 60000 % 60)}:${two(ms / 1000 % 60)},${String(ms % 1000).padStart(3, '0')}`; };
export const toSrt = texts => texts.filter(t => t.style !== 'sticker').sort((a, b) => a.start - b.start)
  .map((t, i) => `${i + 1}\n${stamp(t.start)} --> ${stamp(t.end)}\n${t.text}\n`).join('\n');
export function parseSrt(text) {
  const time = /(\d+):(\d\d):(\d\d)[,.](\d{3})/g, out = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n'), i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = [...lines[i].matchAll(time)].map(m => +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000);
    const words = lines.slice(i + 1).join(' ').replace(/<[^>]*>/g, '').trim().slice(0, 200);
    if (words && b - a >= MIN_CLIP) out.push({ text: words, start: a, end: b });
  }
  return out;
}
/** 16-bit WAV bytes from channel arrays. */
export function wav(channels, rate) {
  const n = channels[0].length, size = n * channels.length * 2, v = new DataView(new ArrayBuffer(44 + size));
  const word = (at, s) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, 36 + size, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, channels.length, true); v.setUint32(24, rate, true); v.setUint32(28, rate * channels.length * 2, true);
  v.setUint16(32, channels.length * 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, size, true);
  let at = 44;
  for (let i = 0; i < n; i++) for (const c of channels) { v.setInt16(at, Math.max(-1, Math.min(1, c[i])) * 32767, true); at += 2; }
  return new Uint8Array(v.buffer);
}
/** A ZIP holding one uncompressed file (the save dialog accepts .zip but not .wav). */
export function zip(name, data) {
  let crc = ~0;
  for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  crc = ~crc >>> 0;
  const file = new TextEncoder().encode(name);
  const record = (size, fields) => { const v = new DataView(new ArrayBuffer(size)); for (const [at, val, bytes] of fields) bytes === 4 ? v.setUint32(at, val, true) : v.setUint16(at, val, true); return new Uint8Array(v.buffer); };
  const local = record(30, [[0, 0x04034b50, 4], [4, 20, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, file.length, 2]]);
  const central = record(46, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, file.length, 2]]);
  const offset = local.length + file.length + data.length;
  const end = record(22, [[0, 0x06054b50, 4], [8, 1, 2], [10, 1, 2], [12, central.length + file.length, 4], [16, offset, 4]]);
  return [local, file, data, central, file, end];
}
