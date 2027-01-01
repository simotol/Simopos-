// Writers for formats the browser cannot make by itself.

// MP3 uses lamejs (LGPL), fetched once from jsDelivr and then kept for offline use.
export const LAME = 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
let loading;
const loadLame = () => window.lamejs ? Promise.resolve() : loading ??= new Promise((ok, no) => {
  const s = Object.assign(document.createElement('script'), { src: LAME, crossOrigin: 'anonymous' });
  s.onload = ok;
  s.onerror = () => { s.remove(); loading = null; no(new Error('MP3 needs internet the first time.')); };
  document.head.append(s);
});
const pcm16 = f => Int16Array.from(f, x => Math.max(-1, Math.min(1, x)) * 32767);

export async function mp3(left, right, rate, kbps, progress) {
  await loadLame();
  const enc = new window.lamejs.Mp3Encoder(2, rate, kbps), l = pcm16(left), r = pcm16(right), parts = [], step = 1152;
  for (let at = 0, n = 0; at < l.length; at += step, n++) {
    const out = enc.encodeBuffer(l.subarray(at, at + step), r.subarray(at, at + step));
    if (out.length) parts.push(new Uint8Array(out));
    if (n % 200 === 0) { progress?.(at / l.length); await new Promise(ok => setTimeout(ok)); }
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}

export function aiff(channels, rate) {
  const n = channels[0].length, size = n * channels.length * 2, v = new DataView(new ArrayBuffer(54 + size));
  const word = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'FORM'); v.setUint32(4, 46 + size); word(8, 'AIFFCOMM'); v.setUint32(16, 18); v.setUint16(20, channels.length);
  v.setUint32(22, n); v.setUint16(26, 16);
  const exp = Math.floor(Math.log2(rate)); // sample rate is an 80-bit float
  v.setUint16(28, 16383 + exp); v.setUint32(30, Math.round(rate * 2 ** (31 - exp))); v.setUint32(34, 0);
  word(38, 'SSND'); v.setUint32(42, 8 + size);
  let at = 54;
  for (let i = 0; i < n; i++) for (const c of channels) { v.setInt16(at, Math.max(-1, Math.min(1, c[i])) * 32767); at += 2; }
  return new Blob([v.buffer], { type: 'audio/aiff' });
}

export function bmp({ data, width, height }) {
  const row = (width * 3 + 3) & ~3, size = 54 + row * height, out = new Uint8Array(size), v = new DataView(out.buffer);
  out.set([66, 77]); v.setUint32(2, size, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
  v.setInt32(18, width, true); v.setInt32(22, height, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * height, true);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const s = ((height - 1 - y) * width + x) * 4, d = 54 + y * row + x * 3;
    out[d] = data[s + 2]; out[d + 1] = data[s + 1]; out[d + 2] = data[s];
  }
  return new Blob([out], { type: 'image/bmp' });
}

export function ico(png, size) { // one PNG wrapped as an icon, up to 256 px
  const head = new Uint8Array(22), v = new DataView(head.buffer);
  v.setUint16(2, 1, true); v.setUint16(4, 1, true); head[6] = size % 256; head[7] = size % 256;
  v.setUint16(10, 1, true); v.setUint16(12, 32, true); v.setUint32(14, png.size, true); v.setUint32(18, 22, true);
  return new Blob([head, png], { type: 'image/x-icon' });
}

/** Animated GIF with a fixed 252-colour palette and light dithering. */
export function gifWriter(width, height, delayMs) {
  const bytes = [], put = (...b) => bytes.push(...b), short = n => put(n & 255, n >> 8);
  const text = s => put(...[...s].map(c => c.charCodeAt(0)));
  text('GIF89a'); short(width); short(height); put(0xf7, 0, 0);
  for (let i = 0; i < 256; i++) {
    if (i < 252) put(Math.round((i / 42 | 0) * 51), Math.round(((i / 6 | 0) % 7) * 42.5), (i % 6) * 51); else put(0, 0, 0);
  }
  put(0x21, 0xff, 11); text('NETSCAPE2.0'); put(3, 1, 0, 0, 0);
  const DITHER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  return {
    add({ data }) {
      put(0x21, 0xf9, 4, 0); short(Math.round(delayMs / 10)); put(0, 0);
      put(0x2c); short(0); short(0); short(width); short(height); put(0, 8);
      const block = [];
      let acc = 0, bits = 0, size = 9, next = 258, table = new Map(), prefix = -1;
      const emit = code => {
        acc |= code << bits; bits += size;
        while (bits >= 8) { block.push(acc & 255); acc >>>= 8; bits -= 8; if (block.length === 255) { put(255, ...block); block.length = 0; } }
      };
      emit(256);
      for (let i = 0; i < width * height; i++) {
        const d = DITHER[(i % width & 3) + ((i / width | 0) & 3) * 4] / 16 - 0.47, o = i * 4;
        const level = (value, steps) => Math.max(0, Math.min(steps, Math.round(value / 255 * steps + d)));
        const pixel = level(data[o], 5) * 42 + level(data[o + 1], 6) * 6 + level(data[o + 2], 5);
        if (prefix < 0) { prefix = pixel; continue; }
        const key = prefix * 256 + pixel, found = table.get(key);
        if (found !== undefined) { prefix = found; continue; }
        emit(prefix); prefix = pixel;
        if (next === 4096) { emit(256); table = new Map(); next = 258; size = 9; }
        else { if (next === 1 << size) size++; table.set(key, next++); }
      }
      emit(prefix); emit(257);
      if (bits) block.push(acc & 255);
      if (block.length) put(block.length, ...block);
      put(0);
    },
    finish() { put(0x3b); return new Blob([Uint8Array.from(bytes)], { type: 'image/gif' }); },
  };
}
