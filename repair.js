// Repair: hide a spot in the picture, and clean or change sound. This covers things up; it cannot
// bring back what another app has already baked into a video or song.
export const HOWS = ['blur', 'fill'];
/** 'none', or "how:x,y,w,h" with the box given as shares of the frame. */
export function parseErase(v) {
  const m = /^(blur|fill):([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/.exec(v);
  if (!m) return null;
  const [x, y, w, h] = m.slice(2).map(Number);
  return [x, y, w, h].every(n => n >= 0 && n <= 1) && w > 0 && h > 0 ? { how: m[1], x, y, w, h } : null;
}
export const validErase = v => v === 'none' || (typeof v === 'string' && !!parseErase(v));

let copy;
export function drawErase(g, canvas, value) {
  const e = parseErase(value);
  if (!e) return;
  const W = canvas.width, H = canvas.height, w = e.w * W, h = e.h * H;
  const x = Math.min(W - w, Math.max(0, e.x * W - w / 2)), y = Math.min(H - h, Math.max(0, e.y * H - h / 2));
  copy ??= document.createElement('canvas');
  copy.width = W; copy.height = H; copy.getContext('2d').drawImage(canvas, 0, 0);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  if (e.how === 'blur') { g.filter = `blur(${Math.max(6, Math.min(w, h) / 5)}px)`; g.drawImage(copy, 0, 0); g.drawImage(copy, 0, 0); }
  else { // stretch the strips just above and below across the box, fading one into the other
    const above = Math.max(0, y - 3), below = Math.min(H - 3, y + h);
    g.drawImage(copy, x, above, w, 3, x, y, w, h);
    for (let i = 0; i < 24; i++) { g.globalAlpha = (i + 1) / 24; g.drawImage(copy, x, below, w, 3, x, y + h * i / 24, w, h / 24 + 1); }
  }
  g.restore();
}

// One filter per choice, used the same way for playing and for export.
const TONES = { none: ['allpass', 3000, 0], voice: ['peaking', 3000, 7], bass: ['lowshelf', 200, 7], hiss: ['lowpass', 5500, 0], hum: ['highpass', 140, 0] };
export const TONE_NAMES = Object.keys(TONES);
export function setTone(filter, tone) {
  const [type, frequency, gain] = TONES[tone] ?? TONES.none;
  filter.type = type; filter.frequency.value = frequency; filter.gain.value = gain;
}
/** Singers are usually in the middle of a stereo song, so left minus right removes most of them. */
export function removeSinging(left, right) {
  const out = new Float32Array(left.length);
  let loud = 0;
  for (let i = 0; i < left.length; i++) { out[i] = (left[i] - right[i]) * 0.9; loud = Math.max(loud, Math.abs(out[i])); }
  if (loud < 0.01) throw new Error('This sound is not stereo, so the singing cannot be separated.');
  return [out, out];
}
