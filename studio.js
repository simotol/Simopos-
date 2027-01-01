// Studio: format converter, wallpaper maker, two-deck DJ mixer and a VJ visual screen.
import { removeSinging } from './repair.js';
import { wav } from './tools.js';
import * as X from './formats.js';
import { sendUi, share } from './send.js';
import { agentUi } from './agent.js';

const $ = id => document.getElementById(id);
const make = (tag, props) => Object.assign(document.createElement(tag), props);
const fit = (g, src, sw, sh, w, h, zoom = 1) => { // cover the whole w×h
  const k = Math.max(w / sw, h / sh) * zoom;
  g.drawImage(src, (w - sw * k) / 2, (h - sh * k) / 2, sw * k, sh * k);
};
const even = n => Math.max(2, Math.round(n / 2) * 2);
const recorderType = kind => [`${kind}/mp4`, `${kind}/webm`].find(x => window.MediaRecorder?.isTypeSupported(x));
const extension = type => type.includes('matroska') ? 'mkv' : type.includes('mp4') ? (type.startsWith('audio') ? 'm4a' : 'mp4') : 'webm';
const wait = (el, event) => new Promise((ok, no) => { el[`on${event}`] = ok; el.onerror = () => no(new Error('This phone cannot open that file.')); });

export function studioUi({ say, saveFile }) {
  let ac, busy = false;
  const audio = () => { ac ??= new AudioContext(); if (ac.state === 'suspended') ac.resume(); return ac; };
  const result = (name, blob) => {
    const b = make('button', { className: 'pri', textContent: `Save ${name} (${(blob.size / 1e6).toFixed(1)} MB)` });
    b.onclick = () => saveFile(name, blob);
    const s = make('button', { textContent: 'Send' });
    s.onclick = () => share({ say, saveFile }, name, blob);
    $('sresult').replaceChildren(b, s); say('Ready. Save or send it.'); b.scrollIntoView({ block: 'nearest' });
  };
  const show = name => {
    for (const p of document.querySelectorAll('[data-sub]')) p.hidden = p.dataset.sub !== name;
    for (const b of document.querySelectorAll('[data-go]')) b.setAttribute('aria-pressed', String(b.dataset.go === name));
    if (name === 'vj') startVisuals();
  };
  for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => show(b.dataset.go);

  sendUi({ say, saveFile });
  agentUi({ say });

  // ---- format converter ----
  const SOUND = [['mp3', 'MP3'], ['wav', 'WAV'], ['aiff', 'AIFF'], ['compressed', 'M4A or WebM']];
  const FORMATS = { image: [['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP'], ['gif', 'GIF'], ['bmp', 'BMP'], ['ico', 'ICO (icon)']],
    video: [['video/mp4', 'MP4'], ['video/webm', 'WebM'], ['video/x-matroska', 'MKV'], ['gif', 'GIF (first 15 s)'], ...SOUND.map(([v, n]) => [v, `Sound only: ${n}`])],
    audio: SOUND };
  let source;
  $('cfile').onchange = e => {
    source = e.target.files[0];
    const kind = source?.type.split('/')[0];
    if (!FORMATS[kind]) { source = null; return say('Choose a video, sound or picture.'); }
    const list = FORMATS[kind].filter(([v]) => !v.startsWith('video/') || window.MediaRecorder?.isTypeSupported(v));
    $('cformat').replaceChildren(...list.map(([value, textContent]) => make('option', { value, textContent })));
    $('cname').textContent = `${source.name} · ${(source.size / 1e6).toFixed(1)} MB`;
    $('cgo').disabled = false;
  };

  async function record(stream, type, rate) {
    const rec = new MediaRecorder(stream, { mimeType: type, ...rate }), parts = [];
    rec.ondataavailable = e => e.data.size && parts.push(e.data);
    const done = new Promise(ok => { rec.onstop = () => ok(new Blob(parts, { type })); });
    rec.start(500);
    return { rec, done, stop: () => { rec.stop(); return done; } };
  }

  async function playThrough(kind, type, gain, longSide, bits) {
    const el = make(kind, { src: URL.createObjectURL(source), playsInline: true });
    const ctx = audio(), node = ctx.createMediaElementSource(el), vol = ctx.createGain(), dest = ctx.createMediaStreamDestination();
    vol.gain.value = gain; node.connect(vol).connect(dest);
    await wait(el, 'loadedmetadata');
    let canvas, frame;
    const tracks = [...dest.stream.getAudioTracks()];
    if (kind === 'video') {
      const k = longSide ? longSide / Math.max(el.videoWidth, el.videoHeight) : 1;
      canvas = make('canvas', { width: even(el.videoWidth * k), height: even(el.videoHeight * k) });
      const g = canvas.getContext('2d');
      const paint = () => { g.drawImage(el, 0, 0, canvas.width, canvas.height); frame = requestAnimationFrame(paint); };
      paint();
      tracks.push(...canvas.captureStream(30).getVideoTracks());
    }
    let left = false;
    const onHide = () => { if (document.hidden) { left = true; el.pause(); el.onended(); } };
    const ended = new Promise(ok => { el.onended = ok; });
    document.addEventListener('visibilitychange', onHide);
    try {
      const r = await record(new MediaStream(tracks), type, kind === 'video' ? { videoBitsPerSecond: bits } : { audioBitsPerSecond: bits });
      el.ontimeupdate = () => say(`Converting… ${Math.floor(el.currentTime)} of ${Math.floor(el.duration || 0)} s. Keep this screen open.`);
      await el.play(); await ended;
      const blob = await r.stop();
      if (left) throw new Error('Stopped because the screen was left.');
      return blob;
    } finally {
      document.removeEventListener('visibilitychange', onHide);
      cancelAnimationFrame(frame); el.pause(); URL.revokeObjectURL(el.src); el.removeAttribute('src');
    }
  }

  async function videoGif(longSide) {
    const el = make('video', { src: URL.createObjectURL(source), muted: true, playsInline: true, preload: 'auto' });
    try {
      await wait(el, 'loadeddata');
      const k = Math.min(1, Math.min(longSide, 640) / Math.max(el.videoWidth, el.videoHeight));
      const c = make('canvas', { width: even(el.videoWidth * k), height: even(el.videoHeight * k) }), g = c.getContext('2d', { willReadFrequently: true });
      const seconds = Math.min(15, Number.isFinite(el.duration) ? el.duration : 15), out = X.gifWriter(c.width, c.height, 100);
      for (let i = 0; i < seconds * 10; i++) {
        const seeked = new Promise(ok => { el.onseeked = ok; setTimeout(ok, 1500); });
        el.currentTime = i / 10 + 0.001; await seeked;
        g.drawImage(el, 0, 0, c.width, c.height); out.add(g.getImageData(0, 0, c.width, c.height));
        if (i % 5 === 0) say(`Making GIF… ${Math.round(i / seconds * 10)}%`);
      }
      return out.finish();
    } finally { URL.revokeObjectURL(el.src); el.removeAttribute('src'); }
  }

  $('cgo').onclick = async () => {
    if (!source || busy) return;
    busy = true; audio(); $('sresult').replaceChildren(); say('Converting…');
    const format = $('cformat').value, side = +$('csize').value, q = $('cquality').value, gain = +$('cvol').value;
    const base = source.name.replace(/\.[^.]+$/, '') || 'simopos';
    try {
      if (source.type.startsWith('image/')) {
        const bmp = await createImageBitmap(source), k = side ? side / Math.max(bmp.width, bmp.height) : 1;
        const c = make('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
        const g = c.getContext('2d');
        if (format === 'image/jpeg' || format === 'bmp' || format === 'gif') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
        g.drawImage(bmp, 0, 0, c.width, c.height);
        const toBlob = (canvas, type, quality) => new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('That size is too big for this phone.')), type, quality));
        if (format === 'bmp') result(`${base}.bmp`, X.bmp(g.getImageData(0, 0, c.width, c.height)));
        else if (format === 'gif') { const w = X.gifWriter(c.width, c.height, 100); w.add(g.getImageData(0, 0, c.width, c.height)); result(`${base}.gif`, w.finish()); }
        else if (format === 'ico') {
          const s = Math.min(256, Math.max(c.width, c.height)), square = make('canvas', { width: s, height: s });
          const k = s / Math.max(c.width, c.height);
          square.getContext('2d').drawImage(c, (s - c.width * k) / 2, (s - c.height * k) / 2, c.width * k, c.height * k);
          result(`${base}.ico`, X.ico(await toBlob(square, 'image/png'), s));
        } else {
          const blob = await toBlob(c, format, { low: 0.5, medium: 0.8, high: 0.95 }[q]);
          result(`${base}.${{ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[blob.type]}`, blob);
        }
      } else if (format === 'gif') {
        result(`${base}.gif`, await videoGif(side || 480));
      } else if (format === 'wav' || format === 'mp3' || format === 'aiff') {
        const decoded = await audio().decodeAudioData(await source.arrayBuffer()).catch(() => { throw new Error('No sound this phone can read.'); });
        const rate = format === 'mp3' ? 44100 : { low: 16000, medium: 32000, high: 48000 }[q];
        const off = new OfflineAudioContext(2, Math.ceil(decoded.duration * rate), rate), s = off.createBufferSource(), g = off.createGain();
        s.buffer = decoded; g.gain.value = gain; s.connect(g).connect(off.destination); s.start();
        const out = await off.startRendering();
        const sides = $('csing').checked ? removeSinging(out.getChannelData(0), out.getChannelData(1)) : [out.getChannelData(0), out.getChannelData(1)];
        if (format === 'mp3') result(`${base}.mp3`, await X.mp3(...sides, rate, { low: 96, medium: 192, high: 320 }[q], p => say(`Making MP3… ${Math.round(p * 100)}%`)));
        else if (format === 'aiff') result(`${base}.aiff`, X.aiff(sides, rate));
        else result(`${base}.wav`, new Blob([wav(sides, rate)], { type: 'audio/wav' }));
      } else {
        const kind = format === 'compressed' ? 'audio' : 'video', type = kind === 'audio' ? recorderType('audio') : format;
        if (!type) throw new Error('This phone cannot make that format.');
        const bits = kind === 'audio' ? { low: 64000, medium: 128000, high: 256000 }[q] : { low: 1e6, medium: 5e6, high: 16e6 }[q];
        const blob = await playThrough(kind, type, gain, side, bits);
        result(`${base}.${extension(type)}`, blob);
      }
    } catch (e) { say('Could not convert: ' + e.message); }
    busy = false;
  };

  // ---- wallpaper ----
  let picture;
  $('wfile').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try { picture = await createImageBitmap(f); $('wname').textContent = f.name; }
    catch { say('That is not a picture this phone can open.'); }
  };
  $('wframe').onclick = async () => {
    picture = await createImageBitmap($('view')); $('wname').textContent = 'Using the current video frame';
  };
  const screenSize = max => {
    const d = window.devicePixelRatio || 1, w = screen.width * d, h = screen.height * d, k = Math.min(1, max / Math.max(w, h));
    return [even(w * k), even(h * k)];
  };
  function scene(g, w, h, t, motion) { // t runs 0..1 and loops
    if (picture) fit(g, picture, picture.width, picture.height, w, h, motion === 'zoom' ? 1.04 + 0.04 * Math.sin(t * Math.PI * 2) : 1);
    else {
      const a = g.createLinearGradient(0, 0, w, h);
      a.addColorStop(0, '#12042f'); a.addColorStop(0.55, '#6a35e8'); a.addColorStop(1, '#ff6a5c');
      g.fillStyle = a; g.fillRect(0, 0, w, h);
    }
    if (motion === 'snow' || motion === 'bubbles') for (let i = 0; i < 90; i++) {
      const x = (i * 0.618 % 1) * w + Math.sin(t * Math.PI * 2 + i) * w * 0.02;
      let y = (i * 0.377 % 1 + t * (1 + i % 2)) % 1;
      if (motion === 'bubbles') y = 1 - y;
      g.beginPath(); g.arc(x, y * h, w * (0.004 + (i % 5) * 0.002) * (motion === 'bubbles' ? 3 : 1), 0, 7);
      g.fillStyle = g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = w * 0.003;
      motion === 'snow' ? g.fill() : g.stroke();
    }
    if (motion === 'waves') for (let k = 0; k < 3; k++) {
      g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w + 20; x += 20) g.lineTo(x, h * (0.72 + k * 0.08) + Math.sin(x / w * 7 + t * Math.PI * 2 * (k + 1)) * h * 0.025);
      g.lineTo(w, h); g.fillStyle = `rgba(255,255,255,${0.12 + k * 0.06})`; g.fill();
    }
  }
  $('wstill').onclick = async () => {
    const [w, h] = screenSize(4096), c = make('canvas', { width: w, height: h });
    scene(c.getContext('2d'), w, h, 0, 'none');
    result(`wallpaper-${w}x${h}.jpg`, await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.95)));
  };
  $('wlive').onclick = async () => {
    const type = recorderType('video');
    if (!type) return say('This phone cannot record video.');
    if (busy) return;
    busy = true; say('Making a 10-second moving wallpaper. Keep this screen open.');
    const [w, h] = screenSize(1920), c = $('wview'), g = c.getContext('2d'), motion = $('wmotion').value;
    c.width = w; c.height = h; c.hidden = false;
    try {
      scene(g, w, h, 0, motion);
      const r = await record(c.captureStream(30), type, { videoBitsPerSecond: 8e6 }), began = performance.now();
      await new Promise(ok => { const step = () => { const t = (performance.now() - began) / 10000; if (t >= 1) return ok(); scene(g, w, h, t, motion); requestAnimationFrame(step); }; step(); });
      result(`live-wallpaper.${extension(type)}`, await r.stop());
    } catch (e) { say('Could not make it: ' + e.message); }
    c.hidden = true; busy = false;
  };

  // ---- DJ: two decks, crossfader, recording ----
  let mix;
  const mixer = () => {
    if (mix) return mix;
    const ctx = audio(), master = ctx.createGain(), analyser = ctx.createAnalyser(), dest = ctx.createMediaStreamDestination();
    analyser.fftSize = 256; master.connect(analyser).connect(ctx.destination); master.connect(dest);
    return mix = { ctx, master, analyser, dest, decks: {} };
  };
  function deck(id) {
    const m = mixer();
    if (m.decks[id]) return m.decks[id];
    const el = make('audio', { preload: 'auto' }), bass = m.ctx.createBiquadFilter(), vol = m.ctx.createGain(), fade = m.ctx.createGain();
    bass.type = 'lowshelf'; bass.frequency.value = 200;
    m.ctx.createMediaElementSource(el).connect(bass).connect(vol).connect(fade).connect(m.master);
    el.onended = el.onpause = el.onplay = () => { $(`dplay${id}`).textContent = el.paused ? `▶ Play ${id}` : `⏸ Pause ${id}`; };
    m.decks[id] = { el, bass, vol, fade };
    cross();
    return m.decks[id];
  }
  const cross = () => { // equal power, so the middle is not quieter
    const x = +$('dcross').value;
    if (mix?.decks.A) mix.decks.A.fade.gain.value = Math.cos(x * Math.PI / 2);
    if (mix?.decks.B) mix.decks.B.fade.gain.value = Math.sin(x * Math.PI / 2);
  };
  $('dcross').oninput = cross;
  for (const id of ['A', 'B']) {
    $(`dfile${id}`).onchange = e => {
      const f = e.target.files[0];
      if (!f) return;
      const d = deck(id);
      if (d.el.src) URL.revokeObjectURL(d.el.src);
      d.el.src = URL.createObjectURL(f); d.el.playbackRate = +$(`dspeed${id}`).value; $(`dname${id}`).textContent = f.name;
    };
    $(`dplay${id}`).onclick = () => {
      const d = deck(id);
      if (!d.el.src) return say(`Choose a song for deck ${id} first.`);
      d.el.paused ? d.el.play().catch(() => say('That file will not play.')) : d.el.pause();
    };
    $(`dloop${id}`).onclick = e => { const d = deck(id); d.el.loop = !d.el.loop; e.target.setAttribute('aria-pressed', String(d.el.loop)); };
    $(`dvol${id}`).oninput = e => { deck(id).vol.gain.value = +e.target.value; };
    $(`dbass${id}`).oninput = e => { deck(id).bass.gain.value = +e.target.value; };
    $(`dspeed${id}`).oninput = e => { const d = deck(id); d.el.playbackRate = +e.target.value; };
  }
  let mixRec;
  $('drec').onclick = async () => {
    if (mixRec) { const r = mixRec; mixRec = null; $('drec').textContent = '● Record mix'; const blob = await r.stop(); return result(`mix.${extension(blob.type)}`, blob); }
    const type = recorderType('audio');
    if (!type) return say('This phone cannot record sound.');
    mixRec = await record(mixer().dest.stream, type, { audioBitsPerSecond: 192000 });
    $('drec').textContent = '■ Stop and save'; say('Recording the mix…');
  };

  // ---- VJ: visuals that move to the DJ music ----
  let back, frame, hue = 260, style = 'bars';
  $('vfile2').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    back?.el?.pause();
    try {
      if (f.type.startsWith('image/')) { const b = await createImageBitmap(f); back = { src: b, w: b.width, h: b.height }; }
      else {
        const el = make('video', { src: URL.createObjectURL(f), muted: true, loop: true, playsInline: true });
        await wait(el, 'loadeddata'); await el.play(); back = { src: el, el, w: el.videoWidth, h: el.videoHeight };
      }
    } catch { say('That file cannot be used as a background.'); }
  };
  $('vclear').onclick = () => { back?.el?.pause(); back = null; };
  for (const b of document.querySelectorAll('[data-vj]')) b.onclick = () => {
    style = b.dataset.vj;
    for (const x of document.querySelectorAll('[data-vj]')) x.setAttribute('aria-pressed', String(x === b));
  };
  $('vhue').oninput = e => { hue = +e.target.value; };
  function startVisuals() {
    if (frame) return;
    const c = $('vscreen'), g = c.getContext('2d'), m = mixer(), data = new Uint8Array(m.analyser.frequencyBinCount);
    const draw = now => {
      if (!c.offsetParent && !vjRec) { frame = null; return; } // not on screen
      m.analyser.getByteFrequencyData(data);
      const w = c.width, h = c.height, beat = data.slice(0, 8).reduce((a, b) => a + b, 0) / 2040, t = now / 1000;
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      if (back) { g.globalAlpha = 0.6 + beat * 0.4; fit(g, back.src, back.w, back.h, w, h, 1 + beat * 0.12); g.globalAlpha = 1; }
      const colour = (i, a = 1) => `hsla(${(hue + i) % 360},95%,60%,${a})`;
      if (style === 'bars') for (let i = 0; i < 48; i++) {
        const v = data[i * 2] / 255; g.fillStyle = colour(i * 4); g.fillRect(i * w / 48 + 1, h - v * h * 0.8, w / 48 - 2, v * h * 0.8);
      } else if (style === 'rings') for (let i = 0; i < 10; i++) {
        g.beginPath(); g.arc(w / 2, h / 2, 12 + i * 18 + data[i * 6] / 255 * 40, 0, 7); g.strokeStyle = colour(i * 24); g.lineWidth = 2 + data[i * 6] / 40; g.stroke();
      } else if (style === 'tunnel') for (let i = 0; i < 14; i++) {
        const k = (i / 14 + t * (0.15 + beat * 0.2)) % 1;
        g.save(); g.translate(w / 2, h / 2); g.rotate(t * 0.4 + i * 0.2); g.strokeStyle = colour(i * 18, k); g.lineWidth = 2 + beat * 10;
        g.strokeRect(-k * w / 2, -k * w / 2, k * w, k * w); g.restore();
      } else for (let i = 0; i < 120; i++) {
        const a = i * 2.4, r = ((i * 0.137 + t * 0.12) % 1) * w * 0.6, v = data[i % 64] / 255;
        g.beginPath(); g.arc(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, 2 + v * 9, 0, 7); g.fillStyle = colour(i * 3, 0.4 + v * 0.6); g.fill();
      }
      const words = $('vwords').value;
      if (words) { g.font = `800 ${34 + beat * 18}px system-ui`; g.textAlign = 'center'; g.fillStyle = '#fff'; g.fillText(words, w / 2, h / 2, w - 20); }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  }
  $('vfull').onclick = () => $('vscreen').requestFullscreen?.().catch(() => say('Full screen is not available.'));
  document.addEventListener('click', e => { if (e.target.closest('[data-tab=studio]') && !document.querySelector('[data-sub=vj]').hidden) startVisuals(); });
  let vjRec;
  $('vrec').onclick = async () => {
    if (vjRec) { const r = vjRec; vjRec = null; $('vrec').textContent = '● Record show'; const blob = await r.stop(); return result(`vj-show.${extension(blob.type)}`, blob); }
    const type = recorderType('video');
    if (!type) return say('This phone cannot record video.');
    startVisuals();
    const stream = new MediaStream([...$('vscreen').captureStream(30).getVideoTracks(), ...mixer().dest.stream.getAudioTracks()]);
    vjRec = await record(stream, type, { videoBitsPerSecond: 6e6 });
    $('vrec').textContent = '■ Stop and save'; say('Recording the show…');
  };
}
