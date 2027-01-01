// Send: messages, home-made stickers and sounds, shared through the phone's own apps.
import { wav } from './tools.js';

const $ = id => document.getElementById(id);
const RATE = 44100;

export async function share({ say, saveFile }, name, blob) {
  const file = new File([blob], name, { type: blob.type });
  if (!navigator.canShare?.({ files: [file] })) { say('This phone cannot share that here, so it is being saved instead.'); return saveFile(name, blob); }
  try { await navigator.share({ files: [file] }); }
  catch (e) { if (e.name !== 'AbortError') say('Not sent: ' + e.message); }
}

// Each sound: length in seconds and how to build it on an offline audio context.
const tone = (c, type, from, to, at, len, gain = 0.5) => {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + len);
  g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
  o.connect(g).connect(c.destination); o.start(at); o.stop(at + len);
};
const noise = (c, at, len, cutoff, gain = 0.6) => {
  const b = c.createBuffer(1, Math.ceil(len * RATE), RATE), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = b; f.type = 'lowpass'; f.frequency.value = cutoff;
  g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
  s.connect(f).connect(g).connect(c.destination); s.start(at);
};
export const SOUNDS = {
  Ding: [1.2, c => { tone(c, 'sine', 1320, 1318, 0, 1.2); tone(c, 'sine', 2640, 2636, 0, 0.6, 0.2); }],
  Pop: [0.2, c => tone(c, 'sine', 300, 900, 0, 0.15, 0.8)],
  Laser: [0.5, c => tone(c, 'sawtooth', 1800, 120, 0, 0.45, 0.3)],
  Drum: [0.6, c => { tone(c, 'sine', 160, 40, 0, 0.5, 0.9); noise(c, 0, 0.08, 3000, 0.3); }],
  Whoosh: [0.8, c => noise(c, 0, 0.8, 1500)],
  Horn: [1, c => { for (const f of [233, 294, 349]) tone(c, 'square', f, f * 0.98, 0, 1, 0.18); }],
  Clap: [1.6, c => { for (let i = 0; i < 45; i++) noise(c, Math.random() * 1.3, 0.05, 2500, 0.3); }],
  Win: [1, c => [523, 659, 784, 1047].forEach((f, i) => tone(c, 'triangle', f, f, i * 0.15, 0.4))],
};
const toWav = buffer => new Blob([wav([buffer.getChannelData(0)], buffer.sampleRate)], { type: 'audio/wav' });
export async function makeSound(name) {
  const [seconds, build] = SOUNDS[name], c = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE);
  build(c);
  return toWav(await c.startRendering());
}

export function sendUi(tools) {
  const { say, saveFile } = tools;
  // ---- message ----
  $('msend').onclick = async () => {
    const text = $('mtext').value.trim();
    if (!text) return say('Type a message first.');
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); say('Copied. Paste it into your chat app.'); }
    } catch (e) { if (e.name !== 'AbortError') say('Not sent: ' + e.message); }
  };
  for (const b of document.querySelectorAll('[data-emo]')) b.onclick = () => { $('mtext').value += b.textContent; };

  // ---- sticker / emoji maker ----
  let photo;
  const canvas = $('sticker'), g = canvas.getContext('2d');
  function draw() {
    const s = canvas.width, mid = s / 2, shape = $('sshape').value, words = $('stext').value, face = $('sface').value;
    g.clearRect(0, 0, s, s); g.save();
    if (shape !== 'none') {
      g.beginPath();
      shape === 'circle' ? g.arc(mid, mid, mid - 4, 0, 7) : g.roundRect(4, 4, s - 8, s - 8, 90);
      g.fillStyle = $('scolour').value; g.fill(); g.clip();
    }
    if (photo) { const k = Math.max(s / photo.width, s / photo.height); g.drawImage(photo, (s - photo.width * k) / 2, (s - photo.height * k) / 2, photo.width * k, photo.height * k); }
    g.restore();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (face) { g.font = `${photo ? 140 : 300}px system-ui`; g.fillText(face, photo ? s - 110 : mid, photo ? 110 : words ? mid - 30 : mid, s - 20); }
    if (words) {
      g.font = '800 72px system-ui'; g.lineWidth = 12; g.lineJoin = 'round'; g.strokeStyle = '#000'; g.fillStyle = '#fff';
      g.strokeText(words, mid, s - 75, s - 40); g.fillText(words, mid, s - 75, s - 40);
    }
  }
  for (const id of ['sface', 'stext', 'sshape', 'scolour']) $(id).oninput = draw;
  $('sphoto').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try { photo = await createImageBitmap(f); draw(); } catch { say('That picture will not open.'); }
  };
  $('sclear').onclick = () => { photo = null; draw(); };
  const png = () => new Promise(ok => { draw(); canvas.toBlob(ok, 'image/png'); });
  $('ssend').onclick = async () => share(tools, 'sticker.png', await png());
  $('ssave').onclick = async () => saveFile('sticker.png', await png());
  draw();

  // ---- sounds ----
  let current, url;
  const player = new Audio();
  const use = (name, blob) => {
    current = { name, blob };
    if (url) URL.revokeObjectURL(url);
    player.src = url = URL.createObjectURL(blob); player.play().catch(() => {});
    $('nsend').disabled = $('nsave').disabled = false; $('nname').textContent = name;
  };
  for (const name of Object.keys(SOUNDS)) {
    const b = Object.assign(document.createElement('button'), { textContent: name });
    b.onclick = async () => use(`${name.toLowerCase()}.wav`, await makeSound(name));
    $('sounds').append(b);
  }
  $('nsend').onclick = () => share(tools, current.name, current.blob);
  $('nsave').onclick = () => saveFile(current.name, current.blob);

  let rec;
  $('nrec').onclick = async () => {
    if (rec) return rec.stop();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { return say('Allow the microphone to record.'); }
    const parts = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = e => parts.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); rec = null; $('nrec').textContent = '🎤 Record voice';
      try {
        const ctx = new AudioContext(), heard = await ctx.decodeAudioData(await new Blob(parts).arrayBuffer());
        ctx.close();
        const speed = +$('nvoice').value, c = new OfflineAudioContext(1, Math.ceil(heard.duration / speed * RATE), RATE), s = c.createBufferSource();
        s.buffer = heard; s.playbackRate.value = speed; s.connect(c.destination); s.start();
        use('voice.wav', toWav(await c.startRendering())); say('Recorded. Send or save it.');
      } catch { say('Nothing was recorded. Try again.'); }
    };
    rec.start(); $('nrec').textContent = '■ Stop'; say('Recording…');
  };
}
