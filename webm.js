// Minimal WebM writer: one VP8 video track, optionally one Opus audio track.
const cat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const bytes = (n, len) => { const b = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { b[i] = n % 256; n = Math.floor(n / 256); } return b; };
const size = n => { const b = bytes(n, 8); b[0] = 1; return b; }; // always 8 bytes, so positions are easy to compute
const el = (id, ...body) => { const data = cat(body); return cat([bytes(id, id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1), size(data.length), data]); };
const uint = (id, n) => el(id, bytes(n, 8));
const str = (id, s) => el(id, new TextEncoder().encode(s));
const float = (id, n) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, n); return el(id, b); };

/** chunks: [{ time (ms), key, data }] for each track, each already in time order. */
export function webm({ width, height, seconds, video, audio = [], audioHead, channels = 2 }) {
  const header = el(0x1a45dfa3, uint(0x4286, 1), uint(0x42f7, 1), uint(0x42f2, 4), uint(0x42f3, 8), str(0x4282, 'webm'), uint(0x4287, 2), uint(0x4285, 2));
  const info = el(0x1549a966, uint(0x2ad7b1, 1000000), float(0x4489, seconds * 1000), str(0x4d80, 'SimoPos'), str(0x5741, 'SimoPos'));
  const tracks = [el(0xae, uint(0xd7, 1), uint(0x73c5, 1), uint(0x83, 1), str(0x86, 'V_VP8'), el(0xe0, uint(0xb0, width), uint(0xba, height)))];
  if (audio.length) tracks.push(el(0xae, uint(0xd7, 2), uint(0x73c5, 2), uint(0x83, 2), str(0x86, 'A_OPUS'), el(0x63a2, audioHead),
    uint(0x56aa, 6500000), uint(0x56bb, 80000000), el(0xe1, float(0xb5, 48000), uint(0x9f, channels))));
  const trackList = el(0x1654ae6b, ...tracks);
  const all = [...video.map(c => ({ ...c, track: 1 })), ...audio.map(c => ({ ...c, track: 2 }))]
    .sort((a, b) => a.time - b.time || b.track - a.track);
  const clusters = [];
  let now;
  for (const c of all) {
    const time = Math.round(c.time);
    if (!now || (c.track === 1 && c.key) || time - now.time > 30000) clusters.push(now = { time, blocks: [] });
    const rel = bytes((time - now.time) & 0xffff, 2);
    now.blocks.push(el(0xa3, Uint8Array.of(0x80 | c.track), rel, Uint8Array.of(c.key ? 0x80 : 0), c.data));
  }
  const built = clusters.map(c => el(0x1f43b675, uint(0xe7, c.time), ...c.blocks));
  const cues = positions => el(0x1c53bb6b, ...clusters.map((c, i) => el(0xbb, uint(0xb3, c.time), el(0xb7, uint(0xf7, 1), uint(0xf1, positions[i])))));
  let at = info.length + trackList.length + cues(clusters.map(() => 0)).length;
  const positions = built.map(b => { const p = at; at += b.length; return p; });
  return new Blob([header, el(0x18538067, info, trackList, cues(positions), ...built)], { type: 'video/webm' });
}
