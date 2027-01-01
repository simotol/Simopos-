import { setTone } from './repair.js';
// Faster-than-real-time export: pictures are encoded as they play at RATE speed,
// sound is mixed separately, and both are written to a WebM file.
import { webm } from './webm.js';
import * as P from './project.js';

export const RATE = 2;
const VIDEO = { codec: 'vp8' }, AUDIO = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 };

export async function whyNot(project, width, height) {
  if (!window.VideoEncoder || !window.AudioEncoder || !window.VideoFrame) return 'This browser cannot do fast export. Use Export.';
  if (project.clips.some(c => c.reverse)) return 'Fast export cannot do reversed clips yet. Use Export.';
  if (project.clips.some(c => c.speed !== 1 && c.volume > 0 && project.sources[c.source].hasAudio !== false))
    return 'Fast export cannot keep voices natural on sped-up or slowed clips. Mute those clips, or use Export.';
  if (P.totalDuration(project) > 600) return 'Fast export works on videos up to 10 minutes. Use Export.';
  const ok = await Promise.all([VideoEncoder.isConfigSupported({ ...VIDEO, width, height }), AudioEncoder.isConfigSupported(AUDIO)]);
  return ok.every(x => x.supported) ? null : 'This phone cannot encode fast export. Use Export.';
}

export async function mixSound(project, media) {
  const total = P.totalDuration(project), ctx = new OfflineAudioContext(2, Math.ceil(total * 48000), 48000), cache = new Map();
  const decode = async id => {
    if (!cache.has(id)) cache.set(id, media.get(id)?.blob.arrayBuffer().then(b => ctx.decodeAudioData(b)).catch(() => null));
    return cache.get(id);
  };
  const source = (buffer, gain, rate = 1) => {
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = gain; g.connect(ctx.destination);
    return { s, g };
  };
  let start = 0, heard = false;
  for (const c of project.clips) {
    const length = P.clipDuration(c);
    const sound = c.volume > 0 && project.sources[c.source].kind !== 'image' ? await decode(c.source) : null;
    if (sound) {
      const { s, g } = source(sound, c.volume, c.speed), filter = ctx.createBiquadFilter();
      setTone(filter, c.tone);
      const fade = P.fadeLength(c);
      if (c.fadeIn) { g.gain.setValueAtTime(0, start); g.gain.linearRampToValueAtTime(c.volume, start + fade); }
      if (c.fadeOut) { g.gain.setValueAtTime(c.volume, start + length - fade); g.gain.linearRampToValueAtTime(0, start + length); }
      s.connect(filter).connect(g); s.start(start, c.in, c.out - c.in); heard = true;
    }
    start += length;
  }
  const bg = project.music, song = bg && await decode(bg.source);
  if (song) {
    const { s, g } = source(song, bg.volume);
    g.gain.setValueAtTime(bg.volume, total - Math.min(1, total / 2)); g.gain.linearRampToValueAtTime(0, total);
    s.loop = true; s.connect(g); s.start(0); heard = true;
  }
  const v = project.voice, speech = v && v.start < total && await decode(v.source);
  if (speech) { const { s, g } = source(speech, v.volume); s.connect(g); s.start(v.start); heard = true; }
  return heard ? ctx.startRendering() : null;
}

async function encodeSound(buffer) {
  const chunks = [];
  let head, failure;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) head = new Uint8Array(meta.decoderConfig.description.slice(0));
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
      chunks.push({ time: chunk.timestamp / 1000, key: true, data });
    }, error: e => { failure = e; },
  });
  enc.configure(AUDIO);
  for (let at = 0; at < buffer.length; at += 4800) {
    const n = Math.min(4800, buffer.length - at), planes = new Float32Array(n * 2);
    planes.set(buffer.getChannelData(0).subarray(at, at + n), 0);
    planes.set(buffer.getChannelData(1).subarray(at, at + n), n);
    const frame = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(at / 48000 * 1e6), data: planes });
    enc.encode(frame); frame.close();
  }
  await enc.flush(); enc.close();
  if (failure) throw failure;
  head ??= Uint8Array.of(79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0); // "OpusHead"
  return { chunks, head };
}

/** Returns { frame(t), finish(seconds) }. Call frame() each time the canvas has been painted. */
export function encoder(canvas, bitrate) {
  const video = [];
  let failure, next = 0, last = -1, lastKey = -10;
  const enc = new VideoEncoder({
    output: chunk => { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); video.push({ time: chunk.timestamp / 1000, key: chunk.type === 'key', data }); },
    error: e => { failure = e; },
  });
  enc.configure({ ...VIDEO, width: canvas.width, height: canvas.height, bitrate, latencyMode: 'realtime' });
  return {
    rate: RATE,
    frame(t) {
      if (failure) throw failure;
      if (t < next - 0.004 || t <= last || enc.encodeQueueSize > 8) return;
      const f = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6) });
      const keyFrame = t - lastKey >= 2;
      enc.encode(f, { keyFrame }); f.close();
      if (keyFrame) lastKey = t;
      last = t; next = Math.max(next + 1 / 30, t + 1 / 60);
    },
    async finish(seconds, sound) {
      await enc.flush(); enc.close();
      if (failure) throw failure;
      const audio = sound ? await encodeSound(sound) : null;
      return { fps: video.length / seconds, blob: webm({ width: canvas.width, height: canvas.height, seconds, video, audio: audio?.chunks, audioHead: audio?.head }) };
    },
  };
}
