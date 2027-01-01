// Frame effects drawn on the canvas. Deterministic in t, so preview and export match.
const noise = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const TAU = Math.PI * 2;
let scratch, tiny;
const sheet = (c, w, h) => {
  c ??= document.createElement('canvas');
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
};
/** A copy of the frame as it is now, so it can be redrawn onto itself. */
function snapshot(s) {
  scratch = sheet(scratch, s.w, s.h);
  const x = scratch.getContext('2d'); x.clearRect(0, 0, s.w, s.h); x.drawImage(s.canvas, 0, 0);
  return scratch;
}
const clear = s => { s.g.fillStyle = '#000'; s.g.fillRect(0, 0, s.w, s.h); };
const fill = (s, style, mode = 'source-over', alpha = 1) => {
  s.g.save(); s.g.globalCompositeOperation = mode; s.g.globalAlpha = alpha; s.g.fillStyle = style; s.g.fillRect(0, 0, s.w, s.h); s.g.restore();
};
const filtered = (s, filter, mode = 'source-over', alpha = 1) => {
  const copy = snapshot(s);
  s.g.save(); s.g.filter = filter; s.g.globalCompositeOperation = mode; s.g.globalAlpha = alpha; s.g.drawImage(copy, 0, 0); s.g.restore();
};

// ---- colour ----
const look = (filter, tint, mode = 'soft-light', alpha = 0.6) => s => { if (filter) filtered(s, filter); if (tint) fill(s, tint, mode, alpha); };
const duo = (dark, light) => s => { filtered(s, 'grayscale(1) contrast(1.15)'); fill(s, dark, 'lighten'); fill(s, light, 'multiply'); };

// ---- particles ----
// dir: 1 falls, -1 rises, 0 floats about.
const particles = ({ marks, colours = ['#fff'], count = 50, speed = 0.15, size = 14, dir = 1, sway = 0.02, twinkle = false }) => s => {
  const { g, w, h, t, u } = s;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < count; i++) {
    const v = speed * (0.6 + noise(i + 2) * 0.8), r = size * (0.5 + noise(i + 4)) * u;
    const y = dir ? ((noise(i + 1) + dir * t * v) % 1 + 1) % 1 : noise(i + 1) + Math.sin(t * v * 6 + i) * 0.04;
    const x = noise(i + 3) + Math.sin(t * (0.6 + noise(i + 5)) + i) * sway;
    g.globalAlpha = twinkle ? Math.abs(Math.sin(t * (1 + noise(i + 6) * 3) + i)) : 0.92;
    g.fillStyle = colours[i % colours.length];
    if (marks) { g.font = `${r}px sans-serif`; g.fillText(marks[i % marks.length], x * w, y * h); }
    else { g.beginPath(); g.arc(x * w, y * h, r / 2, 0, TAU); g.fill(); }
  }
};
const streaks = (count, speed, slant, colour) => s => {
  const { g, w, h, t, u } = s;
  g.strokeStyle = colour; g.lineWidth = 1.3 * u; g.beginPath();
  for (let i = 0; i < count; i++) {
    const y = (noise(i + 1) + t * speed * (1 + noise(i + 2))) % 1, x = noise(i + 3);
    g.moveTo(x * w, y * h); g.lineTo(x * w - slant * u, y * h + 18 * u);
  }
  g.stroke();
};
function fireworks(s) {
  const { g, w, h, t, u } = s;
  g.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 4; k++) {
    const life = (t * 0.6 + k / 4) % 1, turn = Math.floor(t * 0.6 + k / 4);
    const cx = (0.15 + noise(turn * 7 + k) * 0.7) * w, cy = (0.15 + noise(turn * 3 + k) * 0.45) * h;
    g.fillStyle = `hsl(${noise(turn + k * 5) * 360},100%,62%)`; g.globalAlpha = 1 - life;
    for (let i = 0; i < 44; i++) {
      const a = i / 44 * TAU, d = life * (60 + noise(i + k) * 80) * u;
      g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d + life * life * 40 * u, 2.4 * u, 0, TAU); g.fill();
    }
  }
}
function meteors(s) {
  const { g, w, h, t, u } = s;
  g.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const p = (noise(i) + t * (0.35 + noise(i + 1) * 0.4)) % 1, x = (noise(i + 2) * 1.4 - p * 0.5) * w, y = p * h;
    const trail = g.createLinearGradient(x, y, x + 45 * u, y - 70 * u);
    trail.addColorStop(0, 'rgba(255,240,200,1)'); trail.addColorStop(1, 'rgba(255,120,40,0)');
    g.strokeStyle = trail; g.lineWidth = 3 * u; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 45 * u, y - 70 * u); g.stroke();
  }
}
function matrix(s) {
  const { g, w, h, t, u } = s, cell = 14 * u;
  g.font = `${cell}px monospace`; g.textBaseline = 'top';
  for (let c = 0; c * cell < w; c++) {
    const head = (noise(c) + t * (0.2 + noise(c + 9) * 0.5)) % 1.4 * h;
    for (let j = 0; j < 10; j++) {
      g.fillStyle = `rgba(60,255,120,${(1 - j / 10) * 0.8})`;
      g.fillText(noise(c * 31 + Math.floor(head / cell) - j) > 0.5 ? '1' : '0', c * cell, head - j * cell);
    }
  }
}

// ---- light ----
const glow = (s, x, y, r, inner, outer, mode = 'screen') => {
  const p = s.g.createRadialGradient(x, y, 0, x, y, r);
  p.addColorStop(0, inner); p.addColorStop(1, outer); fill(s, p, mode);
};
const shade = (s, colour, from = 0.35) => {
  const { g, w, h } = s, p = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * from, w / 2, h / 2, Math.hypot(w, h) / 2);
  p.addColorStop(0, `rgba(${colour},0)`); p.addColorStop(1, `rgba(${colour},.8)`); fill(s, p);
};
const band = (s, stops, angle, mode, alpha) => {
  const { g, w, h } = s, p = g.createLinearGradient(0, 0, Math.cos(angle) * w, Math.sin(angle) * h);
  stops.forEach((c, i) => p.addColorStop(i / (stops.length - 1), c)); fill(s, p, mode, alpha);
};
const RAINBOW = ['#ff004c', '#ff9a00', '#ffee00', '#00e05a', '#00c8ff', '#7a3cff'];
function rays(s) {
  const { g, w, t } = s;
  g.globalCompositeOperation = 'screen'; g.fillStyle = 'rgba(255,220,150,.16)';
  for (let i = 0; i < 9; i++) {
    const a = 0.25 + i * 0.16 + Math.sin(t * 0.4 + i) * 0.05, far = w * 2.4;
    g.beginPath(); g.moveTo(w, 0); g.lineTo(w + Math.cos(a + 1.5) * far, Math.sin(a + 1.5) * far);
    g.lineTo(w + Math.cos(a + 1.56) * far, Math.sin(a + 1.56) * far); g.fill();
  }
}
function flare(s) {
  const { w, h, t } = s, x = (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.7))) * w, y = h * 0.2;
  glow(s, x, y, w * 0.35, 'rgba(255,245,210,.95)', 'rgba(255,180,60,0)');
  for (let i = 1; i <= 4; i++) glow(s, x + (w / 2 - x) * i * 0.55, y + (h / 2 - y) * i * 0.55, w * 0.04 * i, `hsla(${i * 70},90%,65%,.4)`, `hsla(${i * 70},90%,65%,0)`);
}

// ---- shape changing ----
const slices = (s, n, move, upright = false) => {
  const copy = snapshot(s), { g, w, h } = s, step = (upright ? w : h) / n;
  clear(s);
  for (let i = 0; i < n; i++) {
    const a = i * step, d = move(i / n, i);
    if (upright) g.drawImage(copy, a, 0, step + 1, h, a, d, step + 1, h);
    else g.drawImage(copy, 0, a, w, step + 1, d, a, w, step + 1);
  }
};
const mirror = (across, down) => s => {
  const copy = snapshot(s), { g, w, h } = s;
  if (across) { g.save(); g.translate(w, 0); g.scale(-1, 1); g.drawImage(copy, 0, 0, w / 2, h, 0, 0, w / 2, h); g.restore(); }
  if (down) { const half = snapshot(s); g.save(); g.translate(0, h); g.scale(1, -1); g.drawImage(half, 0, 0, w, h / 2, 0, 0, w, h / 2); g.restore(); }
};
const grid = n => s => {
  const copy = snapshot(s), { g, w, h } = s;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) g.drawImage(copy, x * w / n, y * h / n, w / n, h / n);
};
const kaleido = n => s => {
  const copy = snapshot(s), { g, w, h, t } = s, r = Math.hypot(w, h) / 2;
  clear(s); g.translate(w / 2, h / 2);
  for (let i = 0; i < n; i++) {
    g.save(); g.rotate(i * TAU / n); if (i % 2) g.scale(1, -1);
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, -Math.PI / n, Math.PI / n); g.closePath(); g.clip();
    g.rotate(Math.sin(t * 0.5) * 0.3); g.drawImage(copy, -w / 2, -h / 2); g.restore();
  }
};
const pixels = block => s => {
  const { g, w, h, u } = s, b = block * u;
  tiny = sheet(tiny, Math.max(8, Math.round(w / b)), Math.max(8, Math.round(h / b)));
  tiny.getContext('2d').drawImage(s.canvas, 0, 0, tiny.width, tiny.height);
  g.imageSmoothingEnabled = false; g.drawImage(tiny, 0, 0, w, h);
};
/** Redraws the frame moved, turned and scaled about its centre. */
const move = how => s => {
  const copy = snapshot(s), { g, w, h, t, u } = s, m = { x: 0, y: 0, a: 0, sx: 1, sy: 1, ...how(t, u, w, h) };
  clear(s); g.translate(w / 2 + m.x, h / 2 + m.y); g.rotate(m.a); g.scale(m.sx, m.sy); g.drawImage(copy, -w / 2, -h / 2);
};
const beat = t => Math.pow(1 - (t * 2 % 1), 3);
const echo = (times, scale, turn, alpha) => s => {
  const copy = snapshot(s), { g, w, h, t } = s, wobble = 1 + Math.sin(t * 2) * 0.3;
  g.translate(w / 2, h / 2);
  for (let i = 0; i < times; i++) { g.rotate(turn * wobble); g.scale(scale, scale); g.globalAlpha = alpha; g.drawImage(copy, -w / 2, -h / 2); }
};
function rgbSplit(s) {
  const copy = snapshot(s), { g, w, h, t, u } = s, d = (6 + Math.sin(t * 5) * 4) * u;
  const channel = (colour, dx) => {
    tiny = sheet(tiny, w, h);
    const x = tiny.getContext('2d'); x.globalCompositeOperation = 'source-over'; x.drawImage(copy, 0, 0);
    x.globalCompositeOperation = 'multiply'; x.fillStyle = colour; x.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter'; g.drawImage(tiny, dx, 0);
  };
  clear(s); channel('#f00', -d); channel('#0f0', 0); channel('#00f', d);
}

// ---- retro and frames ----
const grain = s => {
  const { g, w, h, u, frame } = s;
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = noise(i + frame * 3.7) > 0.5 ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.22)';
    g.fillRect(noise(i * 2 + frame) * w, noise(i * 3 + frame * 1.3) * h, 2 * u, 2 * u);
  }
};
const lines = (s, gap, alpha) => { const { g, w, h, u } = s; g.fillStyle = `rgba(0,0,0,${alpha})`; for (let y = 0; y < h; y += gap * u) g.fillRect(0, y, w, gap * u * 0.4); };
const border = (s, colour, thick) => { const { g, w, h, u } = s, b = thick * u; g.strokeStyle = colour; g.lineWidth = b; g.strokeRect(b / 2, b / 2, w - b, h - b); };
const words = (s, text, x, y, colour = '#fff', size = 18) => { const { g, u } = s; g.fillStyle = colour; g.font = `bold ${size * u}px monospace`; g.textBaseline = 'middle'; g.fillText(text, x, y); };
const corners = (s, colour) => {
  const { g, w, h, u } = s, m = 22 * u, l = 40 * u;
  g.strokeStyle = colour; g.lineWidth = 3 * u; g.beginPath();
  for (const [x, y, dx, dy] of [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]]) { g.moveTo(x + dx * l, y); g.lineTo(x, y); g.lineTo(x, y + dy * l); }
  g.stroke();
};

// ---- the list ----
const hologram = (hue, drift) => s => {
  const { g, w, h, t, u } = s;
  filtered(s, `grayscale(1) brightness(1.25) contrast(1.2) sepia(1) saturate(6) hue-rotate(${hue}deg)`);
  slices(s, 48, (p, i) => Math.sin(p * 30 + t * 9) * 2 * u + (noise(i + Math.floor(t * 8) * 13) > 0.94 ? drift * u : 0));
  filtered(s, `blur(${5 * u}px)`, 'screen', 0.6);
  g.fillStyle = 'rgba(0,0,0,.35)'; for (let y = (t * 30 * u) % (6 * u); y < h; y += 6 * u) g.fillRect(0, y, w, 2 * u);
  fill(s, '#000', 'source-over', noise(Math.floor(t * 12)) * 0.18);
};

const GROUPS = {
  'Colour': [
    ['bw', 'Black and white', look('grayscale(1)')], ['noir', 'Film noir', s => { filtered(s, 'grayscale(1) contrast(1.5) brightness(.9)'); shade(s, '0,0,0'); }],
    ['sepia', 'Sepia', look('sepia(1)')], ['vintage', 'Vintage', look('sepia(.5) contrast(.9) saturate(.8)', '#c8a060')],
    ['faded', 'Faded', look('contrast(.75) brightness(1.12) saturate(.7)')], ['vivid', 'Vivid', look('saturate(1.7)')],
    ['punch', 'Punchy', look('contrast(1.4) saturate(1.3)')], ['golden', 'Golden hour', look('saturate(1.2)', '#ff9d00', 'soft-light', 0.9)],
    ['arctic', 'Arctic blue', look('saturate(.8)', '#0077ff', 'soft-light', 0.9)], ['tealorange', 'Movie teal and orange', s => band(s, ['#ff8a00', '#00a0a8'], 1.2, 'soft-light', 0.9)],
    ['sunset', 'Sunset', s => band(s, ['#ff3d7f', '#ff9a00'], 1.57, 'soft-light', 0.9)], ['dawn', 'Dawn', s => band(s, ['#7aa7ff', '#ffc2a0'], 1.57, 'soft-light', 0.9)],
    ['night', 'Night', look('brightness(.55) saturate(.6)', '#102a66', 'color', 0.45)], ['emerald', 'Emerald', look('', '#00a86b', 'color', 0.45)],
    ['rose', 'Rose', look('', '#ff5a8a', 'color', 0.45)], ['purple', 'Purple', look('', '#7a2cff', 'color', 0.5)],
    ['amber', 'Amber', look('', '#ffb000', 'color', 0.55)], ['crimson', 'Crimson', look('contrast(1.2)', '#c1001f', 'color', 0.6)],
    ['negative', 'Negative', look('invert(1)')], ['xray', 'X-ray', look('grayscale(1) invert(1) contrast(1.3)', '#7fd8ff', 'multiply', 0.8)],
    ['alien', 'Alien colours', look('hue-rotate(90deg)')], ['swap', 'Swapped colours', look('hue-rotate(180deg)')],
    ['cycle', 'Changing colours', s => filtered(s, `hue-rotate(${Math.round(s.t * 90 % 360)}deg)`)], ['dream', 'Dream glow', s => filtered(s, `blur(${6 * s.u}px) brightness(1.15)`, 'screen', 0.6)],
    ['bleach', 'Bleached', look('saturate(.35) contrast(1.45) brightness(1.08)')], ['matte', 'Matte', s => { filtered(s, 'contrast(.85)'); fill(s, '#2a2438', 'lighten'); }],
    ['duopink', 'Duotone pink', duo('#3b0a45', '#ff9ec4')], ['duoblue', 'Duotone blue', duo('#041b4d', '#8ff3ff')],
    ['duogold', 'Duotone gold', duo('#2b1700', '#ffd76a')], ['duogreen', 'Duotone green', duo('#002b1c', '#c8ff7a')],
  ],
  'Falling and floating': [
    ['snow', 'Snow', particles({ count: 140, size: 5, speed: 0.12 })], ['blizzard', 'Blizzard', particles({ count: 420, size: 5, speed: 0.55, sway: 0.08 })],
    ['rain', 'Rain', streaks(220, 1, 4, 'rgba(200,220,255,.55)')], ['storm', 'Storm', s => { fill(s, '#06102a', 'source-over', 0.35); streaks(420, 1.4, 11, 'rgba(210,225,255,.65)')(s); if (s.t % 3.4 < 0.12) fill(s, '#fff', 'source-over', 0.6); }],
    ['confetti', 'Confetti', particles({ marks: ['■', '▲', '●', '◆'], colours: RAINBOW, count: 90, size: 12, speed: 0.22, sway: 0.05 })], ['hearts', 'Hearts', particles({ marks: ['❤'], colours: ['#ff2d55', '#ff7aa2'], count: 30, size: 24, dir: -1 })],
    ['stars', 'Stars', particles({ marks: ['★'], colours: ['#ffe45c', '#fff'], count: 45, size: 16, dir: 0, twinkle: true })], ['sparkles', 'Sparkles', particles({ marks: ['✦', '✧'], count: 60, size: 20, dir: 0, speed: 0.05, twinkle: true })],
    ['bubbles', 'Bubbles', particles({ marks: ['○'], colours: ['#cdefff'], count: 35, size: 30, dir: -1, sway: 0.04 })], ['fireflies', 'Fireflies', particles({ colours: ['#eaff5c'], count: 45, size: 7, dir: 0, speed: 0.2, sway: 0.09, twinkle: true })],
    ['dust', 'Floating dust', particles({ colours: ['#fff4d6'], count: 110, size: 3, dir: 0, speed: 0.04, sway: 0.03 })], ['embers', 'Fire sparks', particles({ colours: ['#ffb300', '#ff5a00'], count: 100, size: 5, dir: -1, speed: 0.25, sway: 0.05 })],
    ['petals', 'Flower petals', particles({ marks: ['🌸'], count: 35, size: 18, sway: 0.08 })], ['leaves', 'Falling leaves', particles({ marks: ['🍂', '🍁'], count: 28, size: 22, sway: 0.09 })],
    ['balloons', 'Balloons', particles({ marks: ['🎈'], count: 16, size: 38, dir: -1, speed: 0.1 })], ['money', 'Money rain', particles({ marks: ['💵'], count: 28, size: 28, speed: 0.22, sway: 0.04 })],
    ['notes', 'Music notes', particles({ marks: ['♪', '♫', '♬'], colours: RAINBOW, count: 28, size: 26, dir: -1, sway: 0.05 })], ['smiles', 'Happy faces', particles({ marks: ['😀', '😂', '😍'], count: 24, size: 26 })],
    ['butterflies', 'Butterflies', particles({ marks: ['🦋'], count: 12, size: 28, dir: 0, speed: 0.15, sway: 0.18 })], ['flowers', 'Flowers', particles({ marks: ['🌺', '🌼', '🌻'], count: 30, size: 22 })],
    ['party', 'Party', particles({ marks: ['🎉', '🎊', '✨'], count: 26, size: 28 })], ['fireworks', 'Fireworks', fireworks],
    ['meteors', 'Meteors', meteors], ['matrix', 'Digital rain', matrix],
  ],
  'Light': [
    ['leak', 'Light leak', s => glow(s, (0.5 + 0.5 * Math.sin(s.t * 0.8)) * s.w, 0, s.w * 0.7, 'rgba(255,140,40,.65)', 'rgba(255,40,90,0)')],
    ['leakblue', 'Blue light leak', s => glow(s, s.w, (0.5 + 0.5 * Math.sin(s.t * 0.7)) * s.h, s.w * 0.8, 'rgba(40,160,255,.7)', 'rgba(120,40,255,0)')],
    ['rainbow', 'Rainbow wash', s => band(s, RAINBOW, 0.8 + Math.sin(s.t) * 0.4, 'soft-light', 0.9)], ['sunrays', 'Sun rays', rays], ['flare', 'Lens flare', flare],
    ['spotlight', 'Spotlight', s => glow(s, s.w / 2, s.h / 2, Math.min(s.w, s.h) * 0.65, '#fff', '#111', 'multiply')],
    ['searchlight', 'Moving spotlight', s => glow(s, (0.5 + 0.32 * Math.sin(s.t * 1.3)) * s.w, (0.5 + 0.25 * Math.cos(s.t * 0.9)) * s.h, Math.min(s.w, s.h) * 0.5, '#fff', '#050505', 'multiply')],
    ['disco', 'Disco lights', s => { for (let i = 0; i < 5; i++) glow(s, (0.5 + 0.45 * Math.sin(s.t * (1 + i * 0.3) + i * 2)) * s.w, (0.5 + 0.45 * Math.cos(s.t * (0.8 + i * 0.25) + i)) * s.h, s.w * 0.28, `hsla(${(i * 72 + s.t * 60) % 360},100%,55%,.65)`, 'rgba(0,0,0,0)'); }],
    ['police', 'Police lights', s => { const red = Math.floor(s.t * 2) % 2; glow(s, red ? 0 : s.w, s.h / 2, s.w * 0.9, red ? 'rgba(255,0,0,.7)' : 'rgba(0,60,255,.7)', 'rgba(0,0,0,0)'); }],
    ['flash', 'Beat flash', s => fill(s, '#fff', 'source-over', beat(s.t) * 0.5)],
    ['neon', 'Neon edges', s => { const copy = snapshot(s); s.g.globalCompositeOperation = 'difference'; s.g.drawImage(copy, 3 * s.u, 3 * s.u); s.g.globalCompositeOperation = 'source-over'; filtered(s, 'brightness(2.6) saturate(3) contrast(1.3)'); }],
    ['softglow', 'Soft glow', s => filtered(s, `blur(${12 * s.u}px)`, 'lighten', 0.7)],
    ['fog', 'Fog', s => { for (let i = 0; i < 6; i++) glow(s, ((noise(i) + s.t * 0.04) % 1.4 - 0.2) * s.w, (0.45 + noise(i + 5) * 0.6) * s.h, s.w * 0.45, 'rgba(225,230,240,.4)', 'rgba(225,230,240,0)'); }],
    ['aurora', 'Northern lights', s => { for (let i = 0; i < 4; i++) glow(s, (0.2 + i * 0.2 + Math.sin(s.t * 0.5 + i) * 0.15) * s.w, 0, s.h * 0.75, `hsla(${130 + i * 40},100%,55%,.5)`, 'rgba(0,0,0,0)'); }],
    ['hologram', 'Hologram blue', hologram(160, 18)], ['hologreen', 'Hologram green', hologram(70, 18)], ['holobroken', 'Broken hologram', hologram(250, 60)],
    ['candle', 'Candle light', s => glow(s, s.w / 2, s.h * 0.8, s.w * (0.75 + noise(Math.floor(s.t * 8)) * 0.08), '#ffd28a', '#1a0a00', 'multiply')],
    ['vignette', 'Dark edges', s => shade(s, '0,0,0')], ['whiteedge', 'White edges', s => shade(s, '255,255,255')], ['redalert', 'Red pulse', s => shade(s, `${Math.round(120 + beat(s.t) * 135)},0,0`, 0.15)],
  ],
  'Shape and glitch': [
    ['glitch', 'Glitch', s => { const { g, w, h, u, frame } = s; if (noise(frame) <= 0.55) return; for (let i = 0; i < 6; i++) { const y = noise(frame + i * 11) * h * 0.9, bh = (4 + noise(i + frame) * 24) * u, dx = (noise(frame * 2 + i) - 0.5) * 60 * u; g.drawImage(s.canvas, 0, y, w, bh, dx, y, w, bh); g.fillStyle = i % 2 ? 'rgba(0,255,255,.18)' : 'rgba(255,0,90,.18)'; g.fillRect(0, y, w, bh * 0.4); } }],
    ['rgbsplit', '3D colour split', rgbSplit],
    ['wave', 'Wave', s => slices(s, 60, p => Math.sin(p * 14 + s.t * 5) * 12 * s.u)], ['flag', 'Waving flag', s => slices(s, 60, p => Math.sin(p * 10 + s.t * 6) * 14 * s.u, true)],
    ['heat', 'Heat haze', s => slices(s, 120, p => Math.sin(p * 90 + s.t * 12) * 3 * s.u)], ['blinds', 'Sliding strips', s => slices(s, 10, (p, i) => (i % 2 ? 1 : -1) * Math.abs(Math.sin(s.t * 2)) * 40 * s.u)],
    ['tear', 'Torn picture', s => slices(s, 24, (p, i) => noise(i + Math.floor(s.t * 6) * 31) > 0.8 ? (noise(i * 7 + s.frame) - 0.5) * 90 * s.u : 0)],
    ['mirror', 'Mirror', mirror(true, false)], ['water', 'Top and bottom mirror', mirror(false, true)], ['mirror4', 'Four-way mirror', mirror(true, true)],
    ['kaleido', 'Kaleidoscope', kaleido(8)], ['kaleido12', 'Fine kaleidoscope', kaleido(12)],
    ['grid2', '4 screens', grid(2)], ['grid3', '9 screens', grid(3)], ['grid4', '16 screens', grid(4)],
    ['pixel', 'Pixels', pixels(8)], ['bigpixel', 'Big pixels', pixels(18)],
    ['blur', 'Blur', s => filtered(s, `blur(${7 * s.u}px)`)], ['focus', 'Blur in and out', s => filtered(s, `blur(${Math.abs(Math.sin(s.t * 1.5)) * 10 * s.u}px)`)],
    ['ghost', 'Ghost', s => { const copy = snapshot(s); s.g.globalAlpha = 0.4; s.g.drawImage(copy, Math.sin(s.t * 3) * 30 * s.u, 0); s.g.drawImage(copy, -Math.sin(s.t * 3) * 30 * s.u, 0); }],
    ['zoomblur', 'Zoom blur', echo(6, 1.025, 0, 0.22)], ['tunnel', 'Endless tunnel', echo(8, 0.82, 0, 1)], ['spiral', 'Spiral', echo(10, 0.86, 0.12, 0.85)],
    ['upside', 'Upside down', move(() => ({ a: Math.PI }))],
  ],
  'Movement': [
    ['shake', 'Shake', move((t, u) => ({ x: Math.sin(t * 47) * 5 * u, y: Math.cos(t * 39) * 5 * u, sx: 1.05, sy: 1.05 }))],
    ['quake', 'Earthquake', move((t, u) => ({ x: Math.sin(t * 61) * 18 * u, y: Math.cos(t * 53) * 14 * u, a: Math.sin(t * 43) * 0.03, sx: 1.12, sy: 1.12 }))],
    ['pulse', 'Pulse', move(t => { const k = 1 + Math.abs(Math.sin(t * 4)) * 0.08; return { sx: k, sy: k }; })],
    ['beatzoom', 'Beat zoom', move(t => { const k = 1 + beat(t) * 0.22; return { sx: k, sy: k }; })],
    ['heartbeat', 'Heartbeat', move(t => { const p = t % 1.1, k = 1 + (p < 0.12 || (p > 0.24 && p < 0.36) ? 0.09 : 0); return { sx: k, sy: k }; })],
    ['spin', 'Spin', move(t => ({ a: t * 1.8 % TAU }))], ['swing', 'Swing', move(t => ({ a: Math.sin(t * 2.2) * 0.14, sx: 1.18, sy: 1.18 }))],
    ['bounce', 'Bounce', move((t, u) => ({ y: -Math.abs(Math.sin(t * 5)) * 30 * u, sx: 1.12, sy: 1.12 }))],
    ['sway', 'Side to side', move((t, u) => ({ x: Math.sin(t * 1.6) * 35 * u, sx: 1.18, sy: 1.18 }))],
    ['float', 'Floating', move((t, u) => ({ x: Math.sin(t * 0.9) * 12 * u, y: Math.cos(t * 1.3) * 12 * u, a: Math.sin(t * 0.7) * 0.025, sx: 1.1, sy: 1.1 }))],
    ['jelly', 'Jelly', move(t => ({ sx: 1.08 + Math.sin(t * 7) * 0.08, sy: 1.08 - Math.sin(t * 7) * 0.08 }))],
    ['flipcard', 'Flipping card', move(t => ({ sx: Math.cos(t * 2.5) }))], ['tumble', 'Tumble', move(t => ({ sy: Math.cos(t * 2.5) }))],
    ['popin', 'Pop every second', move(t => { const k = Math.min(1, 0.6 + (t % 1) * 2); return { sx: k, sy: k }; })],
  ],
  'Retro and frames': [
    ['grain', 'Film grain', grain],
    ['vhs', 'VHS tape', s => { grain(s); lines(s, 4, 0.18); const y = (s.t * 0.23 % 1) * s.h; s.g.drawImage(s.canvas, 0, y, s.w, 14 * s.u, 7 * s.u, y, s.w, 14 * s.u); shade(s, '0,0,0'); }],
    ['oldfilm', 'Old film', s => { filtered(s, `sepia(.8) contrast(1.1) brightness(${0.92 + noise(s.frame) * 0.14})`); grain(s); const { g, w, h, u, frame } = s; g.fillStyle = 'rgba(30,20,10,.55)'; for (let i = 0; i < 3; i++) g.fillRect(noise(frame + i * 5) * w, 0, u, h); shade(s, '0,0,0'); }],
    ['scanlines', 'Screen lines', s => lines(s, 5, 0.4)], ['crt', 'Old TV', s => { filtered(s, 'saturate(1.3) contrast(1.15)'); lines(s, 4, 0.3); shade(s, '0,0,0', 0.25); border(s, '#000', 12); }],
    ['static', 'TV static', s => { for (let i = 0; i < 5; i++) grain({ ...s, frame: s.frame + i * 101 }); }],
    ['camera', 'Camera recording', s => { corners(s, '#fff'); const { g, u } = s; if (s.t % 1 < 0.6) { g.fillStyle = '#ff2020'; g.beginPath(); g.arc(44 * u, 46 * u, 7 * u, 0, TAU); g.fill(); } words(s, 'REC', 58 * u, 47 * u); const n = Math.floor(s.t); words(s, `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`, 34 * u, s.h - 44 * u); }],
    ['viewfinder', 'Viewfinder', s => { corners(s, '#7dff7d'); const { g, w, h, u } = s; g.strokeStyle = '#7dff7d'; g.lineWidth = 2 * u; g.beginPath(); g.arc(w / 2, h / 2, 30 * u, 0, TAU); g.moveTo(w / 2 - 44 * u, h / 2); g.lineTo(w / 2 + 44 * u, h / 2); g.moveTo(w / 2, h / 2 - 44 * u); g.lineTo(w / 2, h / 2 + 44 * u); g.stroke(); }],
    ['cinema', 'Cinema bars', s => { s.g.fillStyle = '#000'; s.g.fillRect(0, 0, s.w, s.h * 0.11); s.g.fillRect(0, s.h * 0.89, s.w, s.h * 0.11); }],
    ['polaroid', 'Instant photo', s => { const { g, w, h, u } = s, b = 16 * u; g.fillStyle = '#fdfaf0'; g.fillRect(0, 0, w, b); g.fillRect(0, 0, b, h); g.fillRect(w - b, 0, b, h); g.fillRect(0, h - b * 3.6, w, b * 3.6); }],
    ['filmstrip', 'Film strip', s => { const { g, w, h, u, t } = s, band = 26 * u, step = 30 * u; g.fillStyle = '#000'; g.fillRect(0, 0, w, band); g.fillRect(0, h - band, w, band); g.fillStyle = '#eee'; for (let x = -(t * 60 * u % step); x < w; x += step) { g.fillRect(x, 7 * u, 14 * u, 12 * u); g.fillRect(x, h - 19 * u, 14 * u, 12 * u); } }],
    ['whiteframe', 'White frame', s => border(s, '#fff', 14)], ['goldframe', 'Gold frame', s => { border(s, '#b8860b', 20); border(s, '#ffd75e', 9); }],
    ['neonframe', 'Neon frame', s => { const c = `hsl(${Math.round(s.t * 120 % 360)},100%,60%)`; s.g.shadowColor = c; s.g.shadowBlur = 24 * s.u; border(s, c, 8); }],
    ['halftone', 'Print dots', s => { const { g, w, h, u } = s, step = 7 * u; g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); for (let y = 0; y < h; y += step) for (let x = (y / step) % 2 * step / 2; x < w; x += step) { g.moveTo(x + 2 * u, y); g.arc(x, y, 2 * u, 0, TAU); } g.fill(); }],
  ],
};

const DRAW = new Map(Object.values(GROUPS).flat().map(([id, , draw]) => [id, draw]));
/** For the menu: [group name, [[id, label], …]]. */
export const EFFECT_GROUPS = Object.entries(GROUPS).map(([name, list]) => [name, list.map(([id, label]) => [id, label])]);
export const EFFECTS = ['none', ...DRAW.keys()];

/** An effect value is one id, or up to three joined by "+" and drawn in that order. */
export const MAX_MIX = 3;
export const partsOf = v => String(v).split('+');
export const validEffect = v => typeof v === 'string' && (v === 'none' || (partsOf(v).length <= MAX_MIX && partsOf(v).every(id => DRAW.has(id))));
export function drawEffect(g, canvas, effect, t) {
  for (const id of partsOf(effect)) drawOne(g, canvas, id, t);
}
function drawOne(g, canvas, effect, t) {
  const draw = DRAW.get(effect);
  if (!draw) return;
  const w = canvas.width, h = canvas.height;
  g.save();
  draw({ g, canvas, w, h, t, u: Math.min(w, h) / 360, frame: Math.floor(t * 15) });
  g.restore();
}
/** Warm (positive) or cool (negative) tint, -1..1. */
export function drawWarmth(g, canvas, warmth) {
  if (!warmth) return;
  g.save(); g.globalCompositeOperation = 'soft-light'; g.globalAlpha = Math.abs(warmth);
  g.fillStyle = warmth > 0 ? '#ff8a1f' : '#1f7bff'; g.fillRect(0, 0, canvas.width, canvas.height); g.restore();
}
