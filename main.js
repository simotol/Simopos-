import * as F from './fast.js';
import { libraryUi } from './library-ui.js';
import { studioUi } from './studio.js';
import { share } from './send.js';
import { mixUi } from './mixes.js';
import { styleUi } from './style.js';
import { infoUi } from './info.js';
import { chatsUi } from './chats.js';
import { mapsUi } from './maps.js';
import { checkUi } from './check.js';
import { drawErase, parseErase, setTone } from './repair.js';
import { drawTracks, setPlayhead } from './timeline.js';
import * as P from './project.js';
import { createHistory } from './history.js';
import { cut, find, HALF } from './track.js';
import * as T from './tools.js';
import { STYLES, makeTrack } from './music.js';
import { drawEffect, drawWarmth, EFFECTS, EFFECT_GROUPS } from './effects.js';

const $ = id => document.getElementById(id);
const canvas = $('view'), g = canvas.getContext('2d');
const history = createHistory(P.newProject());
const media = new Map(); // source id -> { video, gain }
const canFilter = typeof g.filter === 'string'; // missing on some iPhones
let t = 0, textId = null, selected = null, run = 0, playing = false, exporting = false, busy = false, audio, recOut;
const say = m => { $('msg').textContent = m; };
const project = () => history.state;

// ---- storage (this browser only) ----
let dbp;
const db = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('simopos', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function kv(mode, fn) {
  const tx = (await db()).transaction('kv', mode), req = fn(tx.objectStore('kv'));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error); });
}
const save = () => kv('readwrite', s => s.put(project(), 'project'))
  .catch(() => say('Could not autosave. Storage may be full or blocked.'));

// ---- media ----
const once = (el, name) => new Promise((ok, no) => {
  const done = e => { clearTimeout(timer); el.removeEventListener(name, done); el.removeEventListener('error', done); e.type === 'error' ? no(new Error('This video format cannot be played here')) : ok(); };
  const timer = setTimeout(() => done({ type: 'error' }), 15000);
  el.addEventListener(name, done); el.addEventListener('error', done);
});
async function openMusic(id, blob) {
  const el = new Audio(); el.preload = 'auto'; el.loop = true;
  const ready = once(el, 'loadedmetadata'); el.src = URL.createObjectURL(blob); el.load(); await ready;
  media.set(id, { video: el, blob }); // same wiring as video
  if (audio) wire(media.get(id));
  return el;
}
async function openImage(id, blob) {
  const image = new Image(); image.src = URL.createObjectURL(blob);
  await image.decode().catch(() => { throw new Error('This picture format cannot be opened here'); });
  media.set(id, { image, blob });
  return image;
}
async function open(id, blob) {
  if (blob.type.startsWith('image/')) return openImage(id, blob);
  const video = document.createElement('video');
  video.playsInline = true; video.preload = 'auto';
  const ready = once(video, 'loadeddata');
  video.src = URL.createObjectURL(blob); video.load();
  await ready;
  if (!Number.isFinite(video.duration)) { // some recordings report no length until scanned
    const c = once(video, 'seeked'); video.currentTime = 1e7; await c;
    const back = once(video, 'seeked'); video.currentTime = 0; await back;
  }
  media.set(id, { video, blob });
  if (audio) wire(media.get(id));
  return video;
}
function wire(m) {
  if (m.gain || !m.video || m.silent) return;
  m.gain = audio.createGain();
  m.filter = audio.createBiquadFilter(); m.filter.type = 'allpass';
  audio.createMediaElementSource(m.video).connect(m.filter).connect(m.gain);
  m.gain.connect(audio.destination); m.gain.connect(recOut);
}
function unlockAudio() { // must run inside a tap
  if (!audio) { audio = new AudioContext(); recOut = audio.createMediaStreamDestination(); }
  audio.resume();
  for (const m of media.values()) {
    wire(m);
    if (m.video && !m.primed && !m.silent) { m.primed = true; if (m.gain) m.gain.gain.value = 0; m.video.play().catch(() => {}); m.video.pause(); }
  }
}

// ---- drawing and playback ----
function size() {
  const [a, b] = $('ratio').value.split(':').map(Number), short = +$('res').value;
  const long = Math.round(short * Math.max(a, b) / Math.min(a, b) / 2) * 2;
  [canvas.width, canvas.height] = a >= b ? [long, short] : [short, long];
}
const keyed = document.createElement('canvas'), snap = document.createElement('canvas');
let snapFor = null; // clip id that the saved frame dissolves into
function removeColour(v, w, h, key) {
  const k = Math.min(1, 720 / Math.max(w, h));
  keyed.width = Math.round(w * k); keyed.height = Math.round(h * k);
  const kg = keyed.getContext('2d', { willReadFrequently: true });
  kg.drawImage(v, 0, 0, keyed.width, keyed.height);
  const img = kg.getImageData(0, 0, keyed.width, keyed.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) d[i + 3] *= P.keyAlpha(d[i], d[i + 1], d[i + 2], key);
  kg.putImageData(img, 0, 0);
  return keyed;
}
function cover(image) {
  const k = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
  const w = image.naturalWidth * k, h = image.naturalHeight * k;
  g.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
}
const reversed = new Map(); // "source:in:out" -> frames in forward order
const FPS = 15, revKey = c => `${c.source}:${c.in}:${c.out}`;
async function prepareReverse() {
  const wanted = project().clips.filter(c => c.reverse);
  for (const key of [...reversed.keys()]) if (!wanted.some(c => revKey(c) === key)) reversed.delete(key);
  for (const c of wanted) {
    const v = media.get(c.source)?.video, key = revKey(c);
    if (!v || reversed.has(key)) continue;
    say('Preparing reversed clip…');
    const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)), frames = [];
    for (let s = c.in; s < c.out; s += 1 / FPS) {
      await seekVideo(v, Math.min(s, v.duration - 0.03));
      const f = Object.assign(document.createElement('canvas'), { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
      f.getContext('2d').drawImage(v, 0, 0, f.width, f.height); frames.push(f);
    }
    reversed.set(key, frames); say('Reversed clip ready.');
  }
}
function paint(clip, bare = false) {
  g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
  if (!clip) return;
  const m = media.get(clip.source);
  let v = m?.video ?? m?.image;
  const frames = clip.reverse && reversed.get(revKey(clip));
  if (frames) v = frames[Math.max(0, Math.min(frames.length - 1, Math.floor((P.clipDuration(clip) - (t - clipStart(clip.id))) * clip.speed * FPS)))];
  const vw = v?.videoWidth ?? v?.naturalWidth ?? v?.width, vh = v?.videoHeight ?? v?.naturalHeight ?? v?.height;
  if (!vw) return;
  const side = clip.rotate % 180 !== 0;
  const w = side ? vh : vw, h = side ? vw : vh;
  const into = Math.max(0, t - clipStart(clip.id)), progress = Math.min(1, into / P.clipDuration(clip));
  const zoom = clip.zoom === 'in' ? 1 + 0.2 * progress : clip.zoom === 'out' ? 1.2 - 0.2 * progress : 1;
  const k = Math.min(canvas.width / w, canvas.height / h) * zoom;
  const back = clip.key !== 'none' && media.get(project().backdrop?.source)?.image;
  if (back) { g.globalAlpha = P.fadeAt(clip, into); cover(back); }
  const picture = clip.key === 'none' ? v : removeColour(v, vw, vh, clip.key);
  g.save(); g.translate(canvas.width / 2, canvas.height / 2);
  if (clip.flip) g.scale(-1, 1);
  if (canFilter) g.filter = `brightness(${clip.brightness}) contrast(${clip.contrast}) saturate(${clip.saturation})`;
  g.globalAlpha = P.fadeAt(clip, t - clipStart(clip.id));
  g.rotate(clip.rotate * Math.PI / 180);
  g.drawImage(picture, -vw * k / 2, -vh * k / 2, vw * k, vh * k);
  g.restore();
  drawErase(g, canvas, clip.erase ?? 'none');
  if (bare) return;
  drawWarmth(g, canvas, clip.warmth);
  drawEffect(g, canvas, clip.effect, t);
  if (clip.dissolve && snapFor === clip.id && into < P.FADE) {
    g.globalAlpha = 1 - into / P.FADE; g.drawImage(snap, 0, 0, canvas.width, canvas.height); g.globalAlpha = 1;
  }
  const layer = project().overlay, spot = P.overlayAt(layer, t);
  const lm = spot && media.get(layer.source), pic = lm?.video ?? lm?.image;
  if (pic) {
    const pw = pic.videoWidth || pic.naturalWidth, ph = pic.videoHeight || pic.naturalHeight;
    let w = canvas.width * spot.size, h = w * ph / pw;
    if (layer.shape === 'circle') w = h = Math.min(w, h);
    const x = canvas.width * spot.x - w / 2, y = canvas.height * spot.y - h / 2;
    g.save(); g.beginPath();
    if (layer.shape === 'circle') g.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
    else if (layer.shape === 'rounded' && g.roundRect) g.roundRect(x, y, w, h, w * 0.12);
    else g.rect(x, y, w, h);
    g.clip();
    const k = Math.max(w / pw, h / ph);
    g.drawImage(pic, x + (w - pw * k) / 2, y + (h - ph * k) / 2, pw * k, ph * k); g.restore();
  }
  const logo = project().logo, mark = logo && media.get(logo.source)?.image;
  if (mark) {
    const lw = canvas.width * 0.18, lh = lw * mark.naturalHeight / mark.naturalWidth, pad = canvas.width * 0.03;
    g.drawImage(mark, logo.corner[1] === 'l' ? pad : canvas.width - lw - pad, logo.corner[0] === 't' ? pad : canvas.height - lh - pad, lw, lh);
  }
  drawTexts();
}
const clipStart = id => { let s = 0; for (const c of project().clips) { if (c.id === id) break; s += P.clipDuration(c); } return s; };
function wrap(text, width) {
  const lines = [''];
  for (const word of text.trim().split(/\s+/)) {
    for (const ch of (lines.at(-1) ? ' ' : '') + word) {
      if (g.measureText(lines.at(-1) + ch).width > width && lines.at(-1)) {
        const last = lines.at(-1), cut = last.lastIndexOf(' ');
        if (cut > 0) { lines[lines.length - 1] = last.slice(0, cut); lines.push(last.slice(cut + 1) + ch); }
        else lines.push(ch.trim());
      } else lines[lines.length - 1] += ch;
    }
  }
  return lines;
}
function drawTexts() {
  const total = P.totalDuration(project());
  for (const x of project().texts) {
    if (t < x.start || t > x.end || (t === x.end && t < total)) continue;
    g.save();
    const size = Math.round(Math.min(canvas.width, canvas.height) * ({ title: 0.11, sticker: 0.22 }[x.style] ?? 0.065));
    g.font = `700 ${size}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = wrap(x.text, canvas.width * 0.88), h = size * 1.25, block = h * lines.length;
    let y = { top: canvas.height * 0.07, middle: (canvas.height - block) / 2, bottom: canvas.height * 0.93 - block }[x.position] + h / 2;
    if (x.style === 'title') g.globalAlpha = Math.min(1, (t - x.start) / 0.4 + 0.05);
    for (const line of lines) {
      if (x.style === 'box') {
        const w = g.measureText(line).width + size * 0.6;
        g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect((canvas.width - w) / 2, y - h / 2, w, h);
      } else { g.lineWidth = size * 0.16; g.lineJoin = 'round'; g.strokeStyle = '#000'; g.strokeText(line, canvas.width / 2, y); }
      g.fillStyle = x.style === 'title' ? '#ffd23f' : '#fff'; g.fillText(line, canvas.width / 2, y);
      y += h;
    }
    g.restore();
  }
}
async function seekVideo(v, time) {
  if (Math.abs(v.currentTime - time) < 0.01 && !v.seeking) return;
  const done = once(v, 'seeked'); v.currentTime = time; await done;
}
let seekJob = 0;
async function show() {
  const job = ++seekJob, at = P.locate(project(), t);
  if (!at) return paint();
  syncLayer(false);
  const layerVideo = media.get(project().overlay?.source)?.video;
  if (layerVideo?.seeking) layerVideo.addEventListener('seeked', () => { if (job === seekJob && !playing) paint(at.clip); }, { once: true });
  if (media.get(at.clip.source)?.image || (at.clip.reverse && reversed.has(revKey(at.clip)))) return paint(at.clip);
  const v = media.get(at.clip.source)?.video;
  if (!v) return paint();
  try { await seekVideo(v, Math.min(at.sourceTime, v.duration - 0.03)); } catch { return; }
  if (job === seekJob && !playing) paint(at.clip);
}
function syncLayer(run, rate = 1) {
  const o = project().overlay, v = o && media.get(o.source)?.video;
  if (!v) return;
  const on = t >= o.start && t <= o.end, want = (t - o.start) % v.duration;
  if (!on || !run) { v.pause(); if (on && !run && Math.abs(v.currentTime - want) > 0.05) v.currentTime = want; return; }
  if (Math.abs(v.currentTime - want) > 0.35) v.currentTime = want;
  v.playbackRate = rate;
  if (v.paused) v.play().catch(() => {});
}
function syncVoice(run) {
  const o = project().voice, m = o && media.get(o.source);
  if (!m) return;
  const want = t - o.start, on = run && want >= 0 && want < o.duration;
  if (!on) return m.video.pause();
  if (m.gain) m.gain.gain.value = o.volume;
  if (Math.abs(m.video.currentTime - want) > 0.35) m.video.currentTime = want;
  if (m.video.paused) m.video.play().catch(() => {});
}
function clock() {
  const total = P.totalDuration(project());
  $('seek').max = total; $('seek').value = t;
  $('time').textContent = `${t.toFixed(1)} / ${total.toFixed(1)} s`;
  setPlayhead(t);
}
function stop() {
  run++; playing = false;
  for (const m of media.values()) m.video?.pause();
  $('play').textContent = 'Play';
}
/** Plays the timeline from t. Resolves true if it reached the end. */
async function play(recorder, fast) {
  const R = fast?.rate ?? 1; // fast export plays quicker and silently
  stop(); const me = ++run; playing = true; $('play').textContent = 'Pause';
  const total = P.totalDuration(project());
  if (t >= total - 0.05) t = 0;
  snapFor = null;
  await prepareReverse();
  if (me !== run) return false;
  let { index, start, sourceTime } = P.locate(project(), t);
  const bg = project().music, song = fast || !bg ? null : media.get(bg.source);
  if (song) { await seekVideo(song.video, t % bg.duration); if (me !== run) return false; song.gain.gain.value = 0; }
  for (; index < project().clips.length; index++) {
    const c = project().clips[index], m = media.get(c.source), v = m.video;
    if (v && !c.reverse) {
      await seekVideo(v, sourceTime);
      if (me !== run) return false;
      m.gain.gain.value = c.reverse || fast ? 0 : c.volume; v.playbackRate = c.speed * R;
      const f = m.filter;
      setTone(f, c.tone);
      await v.play();
      if (me !== run) { v.pause(); return false; }
    }
    if (song) { await song.video.play(); if (me !== run) return false; }
    paint(c);
    if (recorder?.state === 'paused') recorder.resume();
    await new Promise(next => {
      const began = performance.now(), offset = Math.max(0, (sourceTime - c.in) / c.speed);
      const tick = () => {
        if (me !== run) return next();
        const into = v && !c.reverse ? Math.max(v.currentTime - c.in, 0) / c.speed : offset + (performance.now() - began) * R / 1000;
        t = start + Math.min(into, P.clipDuration(c)); clock();
        const fade = P.fadeAt(c, t - start);
        if (v && !c.reverse) m.gain.gain.value = fast ? 0 : c.volume * fade;
        if (song) song.gain.gain.value = bg.volume * Math.max(0, Math.min(1, (total - t) / Math.min(1, total / 2)));
        syncLayer(true, R); syncVoice(!fast);
        paint(c);
        try { fast?.frame(t); } catch (e) { fast.failure = e; return next(); }
        if (v && !c.reverse ? v.currentTime >= c.out - 0.03 || v.ended : into >= P.clipDuration(c)) return next();
        requestAnimationFrame(tick);
      };
      tick();
    });
    if (me !== run || fast?.failure) return false;
    if (recorder?.state === 'recording') recorder.pause();
    v?.pause(); song?.video.pause(); syncLayer(false); syncVoice(false);
    const after = project().clips[index + 1];
    if (after?.dissolve) { // keep the last frame to blend from
      paint(c, true); snap.width = canvas.width; snap.height = canvas.height;
      snap.getContext('2d').drawImage(canvas, 0, 0); snapFor = after.id;
    }
    start += P.clipDuration(c);
    sourceTime = project().clips[index + 1]?.in;
  }
  t = total; clock(); stop();
  return true;
}

// ---- editing ----
function render() {
  const p = project(), has = p.clips.length > 0;
  if (!p.clips.some(c => c.id === selected)) selected = P.locate(p, t)?.clip.id ?? null;
  const c = p.clips.find(x => x.id === selected);
  $('line').replaceChildren(...p.clips.map((x, i) => {
    const b = document.createElement('button');
    b.textContent = `${i + 1}. ${p.sources[x.source].name} · ${P.clipDuration(x).toFixed(1)}s`;
    b.style.width = Math.max(90, P.clipDuration(x) * 14) + 'px';
    b.setAttribute('aria-pressed', x.id === selected);
    b.disabled = exporting;
    b.onclick = () => { stop(); selected = x.id; t = p.clips.slice(0, i).reduce((s, y) => s + P.clipDuration(y), 0); render(); show(); };
    return b;
  }));
  if (!p.texts.some(x => x.id === textId)) textId = null;
  drawTracks($('tracks'), p, {
    selected, textId, locked: exporting,
    onClip: (id, s) => { stop(); selected = id; t = s; render(); show(); },
    onText: id => { const x = p.texts.find(y => y.id === id); stop(); textId = id; $('words').value = x.text; $('pos').value = x.position; $('tstyle').value = x.style; t = Math.min(x.start + 0.4, P.totalDuration(p)); openTab('text'); render(); show(); },
    onPick: (tab, s) => { stop(); if (tab !== 'layer-none') openTab(tab); else openTab('music'); t = Math.min(s, P.totalDuration(p)); selected = P.locate(p, t)?.clip.id; render(); show(); },
    onSeek: s => { stop(); t = s; selected = P.locate(p, t)?.clip.id; render(); show(); },
    onMove: (kind, id, s) => {
      if (kind === 'text') { const x = p.texts.find(y => y.id === id); textEdit(P.updateText, id, { start: s, end: s + (x.end - x.start) }); }
      else if (kind === 'voice') textEdit(P.setVoice, { ...p.voice, start: s });
      else { const o = p.overlay, d = s - o.start; textEdit(P.setOverlay, { ...o, start: s, end: o.end + d, path: o.path?.map(k => ({ ...k, t: k.t + d })) }); }
    },
  });
  $('texts').replaceChildren(...p.texts.map(x => {
    const b = document.createElement('button');
    b.textContent = `${x.start.toFixed(1)}–${x.end.toFixed(1)}s  ${x.text}`;
    b.setAttribute('aria-pressed', x.id === textId); b.disabled = exporting;
    b.onclick = () => { stop(); textId = x.id; $('words').value = x.text; $('pos').value = x.position; $('tstyle').value = x.style; t = Math.min(x.start + 0.4, P.totalDuration(p)); render(); show(); };
    return b;
  }));
  for (const id of ['tadd']) $(id).disabled = exporting || !has;
  for (const id of ['tsave', 'tstart', 'tend', 'tdel']) $(id).disabled = exporting || !textId;
  mixes.show(c?.effect ?? 'none', exporting || !has);
  for (const k of ['zoom', 'key', 'warmth']) { $(k).disabled = exporting || !has; if (c) $(k).value = c[k]; }
  for (const k of ['fxprev', 'fxrand', 'fxnext']) $(k).disabled = exporting || !has;
  $('dissolve').disabled = exporting || !c || p.clips[0]?.id === c.id;
  $('dissolve').setAttribute('aria-pressed', !!c?.dissolve);
  $('lfile').disabled = $('bfile').disabled = exporting || !has;
  $('ldel').disabled = $('corner').disabled = exporting || !p.logo;
  $('bdel').disabled = exporting || !p.backdrop;
  if (p.logo) $('corner').value = p.logo.corner;
  for (const id of ['silence', 'scenes', 'auto', 'wav', 'shot', 'backup', 'restore', 'srtin', 'srtout']) $(id).disabled = exporting || !has;
  $('usemusic').disabled = $('style').disabled = $('autoedit').disabled = exporting || !has;
  if (c && p.sources[c.source].kind === 'image') for (const id of ['silence', 'scenes', 'wav']) $(id).disabled = true;
  $('tone').disabled = exporting || !has; if (c) $('tone').value = c.tone;
  const spot = parseErase(c?.erase ?? 'none');
  $('ehow').value = spot?.how ?? 'none';
  if (spot) for (const k of ['x', 'y', 'w', 'h']) $(`e${k}`).value = spot[k]; // when off, the sliders stay where they were left
  for (const k of ['ehow', 'ex', 'ey', 'ew', 'eh']) $(k).disabled = exporting || !has;
  $('reverse').disabled = exporting || !c || p.sources[c.source].kind === 'image';
  $('reverse').setAttribute('aria-pressed', !!c?.reverse);
  $('vfile').disabled = $('ofile').disabled = exporting || !has;
  $('vhere').disabled = $('vdel').disabled = exporting || !p.voice;
  $('vname').textContent = p.voice ? `${p.voice.name} starts at ${p.voice.start.toFixed(1)}s` : 'No voice-over.';
  for (const id of ['ostart', 'oend', 'ofrom', 'oto', 'oshape', 'ox', 'oy', 'osize', 'odel', 'track']) $(id).disabled = exporting || !p.overlay;
  $('oname').textContent = p.overlay ? `${p.overlay.name}, ${p.overlay.start.toFixed(1)}–${p.overlay.end.toFixed(1)}s` : 'No second layer.';
  if (p.overlay) $('oshape').value = p.overlay.shape;
  $('pics').textContent = `Logo: ${p.logo?.name ?? 'none'} · Screen background: ${p.backdrop?.name ?? 'black'}`;
  $('mname').textContent = p.music ? p.music.name : 'No music yet.';
  $('mvol').disabled = $('mdel').disabled = exporting || !p.music;
  if (p.music) $('mvol').value = p.music.volume;
  $('mfile').disabled = exporting || !has;
  for (const k of ['brightness', 'contrast', 'saturation']) { $(k).disabled = exporting || !has || !canFilter; if (c) $(k).value = c[k]; }
  for (const k of ['fadeIn', 'fadeOut']) { $(k).disabled = exporting || !has; $(k).setAttribute('aria-pressed', !!c?.[k]); }
  for (const id of ['mono', 'normal']) $(id).disabled = exporting || !has || !canFilter;
  for (const id of ['fast', 'back', 'fwd', 'play', 'split', 'start', 'end', 'left', 'right', 'dup', 'del', 'speed', 'rot', 'flip', 'vol', 'export', 'seek'])
    $(id).disabled = exporting || !has;
  for (const id of ['file', 'ratio', 'res', 'clear']) $(id).disabled = exporting;
  $('undo').disabled = exporting || !history.canUndo;
  $('redo').disabled = exporting || !history.canRedo;
  const photo = c && p.sources[c.source].kind === 'image';
  if (photo) $('speed').disabled = $('vol').disabled = true;
  $('freeze').disabled = exporting || !has || P.locate(p, t) && p.sources[P.locate(p, t).clip.source].kind === 'image';
  $('longer').disabled = $('shorter').disabled = exporting || !photo;
  if (c) { $('speed').value = c.speed; $('vol').value = c.volume; }
  clock();
}
function changed() { // keep the preview on the clip being edited
  const p = project(); t = Math.min(t, P.totalDuration(p));
  const i = p.clips.findIndex(c => c.id === selected);
  if (i >= 0 && P.locate(p, t).clip.id !== selected) t = p.clips.slice(0, i).reduce((s, c) => s + P.clipDuration(c), 0);
  render(); show(); save();
}
function edit(op, ...args) {
  stop();
  try { history.apply(op, ...args); say('Saved on this device.'); changed(); } catch (e) { say(e.message); }
}
const current = () => project().clips.find(c => c.id === selected);
function trimAtPlayhead(which) {
  const at = P.locate(project(), t);
  if (!at) return;
  selected = at.clip.id;
  edit(P.trim, at.clip.id, which === 'in' ? at.sourceTime : at.clip.in, which === 'out' ? at.sourceTime : at.clip.out);
  if (which === 'in') { t = at.start; clock(); show(); }
}
$('split').onclick = () => {
  edit(P.split, t);
  selected = P.locate(project(), t)?.clip.id ?? null; render(); // select the part under the playhead
};
$('start').onclick = () => trimAtPlayhead('in');
$('end').onclick = () => trimAtPlayhead('out');
$('left').onclick = () => edit(P.move, selected, -1);
$('right').onclick = () => edit(P.move, selected, 1);
$('dup').onclick = () => edit(P.duplicate, selected);
$('del').onclick = () => edit(P.remove, selected);
$('speed').onchange = e => edit(P.setProps, selected, { speed: +e.target.value });
$('vol').onchange = e => edit(P.setProps, selected, { volume: +e.target.value });
$('rot').onclick = () => edit(P.setProps, selected, { rotate: (current().rotate + 90) % 360 });
$('flip').onclick = () => edit(P.setProps, selected, { flip: !current().flip });
$('undo').onclick = () => { stop(); history.undo(); changed(); };
$('redo').onclick = () => { stop(); history.redo(); changed(); };
$('seek').oninput = e => { stop(); t = +e.target.value; selected = P.locate(project(), t)?.clip.id; render(); show(); };
$('ratio').onchange = $('res').onchange = () => { stop(); size(); show(); };
$('play').onclick = () => {
  if (playing) return stop();
  unlockAudio();
  play().catch(e => { stop(); say('Playback failed: ' + e.message); });
};
$('addl').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
$('file').onchange = e => { const files = [...e.target.files]; e.target.value = ''; return addMedia(files); };
async function addMedia(files) {
  if (busy || exporting) return;
  busy = true; stop();
  for (const f of files) {
    say(`Opening ${f.name}…`);
    try {
      const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const v = await open(id, f);
      if (f.type.startsWith('image/')) history.apply(P.addPhoto, id, { name: f.name, width: v.naturalWidth, height: v.naturalHeight });
      else {
        if (!v.videoWidth) throw new Error('No playable picture in this file');
        history.apply(P.addSource, id, { name: f.name, duration: v.duration, width: v.videoWidth, height: v.videoHeight });
      }
      selected = project().clips.at(-1).id; // show what was just added
      changed(); // show the video first; copying a big file takes a while
      say('Added. Saving a copy on this device…');
      kv('readwrite', s => s.put(f, 'media:' + id))
        .then(() => say('Added and saved on this device.'))
        .catch(() => say('Added, but too big to save here. It will be gone if you close the page.'));
    } catch (err) { say(`${f.name}: ${err.message}`); }
  }
  busy = false;
}
let armed;
$('clear').onclick = async () => {
  if (!armed) { armed = setTimeout(() => { armed = null; $('clear').textContent = 'New project'; }, 3000); $('clear').textContent = 'Tap again to erase this project'; return; }
  clearTimeout(armed); armed = null; $('clear').textContent = 'New project';
  stop(); await kv('readwrite', s => s.clear()).catch(() => {});
  media.clear(); history.reset(P.newProject()); t = 0; $('result').replaceChildren(); say('New project.'); render(); paint();
};

// ---- effects ----
for (const [name, list] of EFFECT_GROUPS) {
  const group = Object.assign(document.createElement('optgroup'), { label: `${name} (${list.length})` });
  group.append(...list.map(([id, label]) => new Option(label, id)));
  $('effect').append(group);
}
const pickEffect = id => { $('effect').value = id; $('effect').onchange({ target: $('effect') }); say(`${EFFECTS.indexOf(id)} of ${EFFECTS.length - 1}: ${$('effect').selectedOptions[0].text}. Tap Play to see it.`); };
const stepEffect = by => pickEffect(EFFECTS[(EFFECTS.indexOf($('effect').value) + by + EFFECTS.length) % EFFECTS.length]);
$('fxprev').onclick = () => stepEffect(-1);
$('fxnext').onclick = () => stepEffect(1);
$('fxrand').onclick = () => pickEffect(EFFECTS[1 + Math.floor(Math.random() * (EFFECTS.length - 1))]);
$('dissolve').onclick = () => edit(P.setProps, selected, { dissolve: !current().dissolve });
const mixes = mixUi({ say, saveFile, share, apply: effect => edit(P.setProps, selected, { effect }) });
for (const k of ['zoom', 'key']) $(k).onchange = e => edit(P.setProps, selected, { [k]: e.target.value });
$('warmth').onchange = e => edit(P.setProps, selected, { warmth: +e.target.value });
async function choosePicture(e, op, extra) {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || busy) return;
  busy = true; stop();
  try {
    const id = 'p' + Date.now().toString(36);
    await openImage(id, f);
    history.apply(op, { source: id, name: f.name, ...extra });
    let kept = true;
    await kv('readwrite', s => s.put(f, 'media:' + id)).catch(() => { kept = false; });
    say(kept ? 'Picture added.' : 'Picture added, but it could not be saved on this device.');
    changed();
  } catch (err) { say(err.message); }
  busy = false;
}
$('lfile').onchange = e => choosePicture(e, P.setLogo, { corner: $('corner').value });
$('bfile').onchange = e => choosePicture(e, P.setBackdrop, {});
$('corner').onchange = e => edit(P.setLogo, { ...project().logo, corner: e.target.value });
$('ldel').onclick = () => edit(P.setLogo, null);
$('bdel').onclick = () => edit(P.setBackdrop, null);

// ---- reverse, tone, voice-over, second layer ----
$('reverse').onclick = async () => { edit(P.setProps, selected, { reverse: !current().reverse }); try { await prepareReverse(); show(); } catch (e) { say(e.message); } };
$('tone').onchange = e => edit(P.setProps, selected, { tone: e.target.value });
for (const k of ['ehow', 'ex', 'ey', 'ew', 'eh']) $(k).onchange = () => {
  if (k !== 'ehow' && $('ehow').value === 'none') $('ehow').value = 'blur'; // moving a slider switches it on
  edit(P.setProps, selected, { erase: $('ehow').value === 'none' ? 'none' : `${$('ehow').value}:${['ex', 'ey', 'ew', 'eh'].map(i => $(i).value).join(',')}` });
};
async function addFile(e, make) {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || busy) return;
  busy = true; stop(); say(`Opening ${f.name}…`);
  try {
    const id = 'x' + Date.now().toString(36);
    await make(id, f);
    let kept = true;
    await kv('readwrite', s => s.put(f, 'media:' + id)).catch(() => { kept = false; });
    say(kept ? 'Added.' : 'Added, but too big to save on this device.');
    changed();
  } catch (err) { say(`${f.name}: ${err.message}`); }
  busy = false;
}
$('vfile').onchange = e => addFile(e, async (id, f) => {
  const el = await openMusic(id, f); el.loop = false;
  history.apply(P.setVoice, { source: id, name: f.name, duration: el.duration, start: t, volume: 1 });
});
$('vhere').onclick = () => textEdit(P.setVoice, { ...project().voice, start: t });
$('vdel').onclick = () => textEdit(P.setVoice, null);
$('ofile').onchange = e => addFile(e, async (id, f) => {
  const el = await open(id, f), kind = f.type.startsWith('image/') ? 'image' : 'video';
  if (kind === 'video') { el.muted = true; el.loop = true; media.get(id).silent = true; }
  const total = P.totalDuration(project()), spot = { x: 0.75, y: 0.25, size: 0.35 };
  const start = Math.max(0, Math.min(t, total - 0.5));
  history.apply(P.setOverlay, { source: id, name: f.name, kind, start, end: total, shape: 'rounded', from: spot, to: spot });
});
const layerEdit = props => textEdit(P.setOverlay, { ...project().overlay, ...props });
const spot = () => ({ x: +$('ox').value, y: +$('oy').value, size: +$('osize').value });
$('ofrom').onclick = () => layerEdit({ from: spot(), to: spot(), path: undefined });
$('oto').onclick = () => layerEdit({ to: spot(), path: undefined });
let picking = false;
$('track').onclick = () => { stop(); picking = true; say('Now tap the object in the video for the layer to follow.'); };
function grayFrame() {
  const w = 160, h = Math.round(w * canvas.height / canvas.width);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), cg = c.getContext('2d', { willReadFrequently: true });
  cg.drawImage(canvas, 0, 0, w, h);
  const rgba = cg.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = (rgba[i * 4] * 3 + rgba[i * 4 + 1] * 6 + rgba[i * 4 + 2]) / 10;
  return { data, width: w, height: h };
}
async function frameAt(time) { // the clip picture only, without layer, logo or text
  t = time;
  const at = P.locate(project(), t), v = media.get(at.clip.source)?.video;
  if (v && !at.clip.reverse) await seekVideo(v, Math.min(at.sourceTime, v.duration - 0.03));
  paint(at.clip, true);
  return grayFrame();
}
canvas.onclick = async e => {
  if (!picking || busy) return;
  picking = false; busy = true;
  const box = canvas.getBoundingClientRect(), start = t;
  try {
    // the element may be letterboxed by CSS, so map through the drawn area
    const k = Math.min(box.width / canvas.width, box.height / canvas.height);
    const fx = (e.clientX - box.left - (box.width - canvas.width * k) / 2) / (canvas.width * k);
    const fy = (e.clientY - box.top - (box.height - canvas.height * k) / 2) / (canvas.height * k);
    await prepareReverse(); say('Tracking…');
    let frame = await frameAt(start);
    const clamp = (v, max) => Math.round(Math.min(Math.max(v, HALF), max - HALF - 1));
    let x = clamp(fx * frame.width, frame.width), y = clamp(fy * frame.height, frame.height);
    const patch = cut(frame, x, y), end = Math.min(project().overlay.end, P.totalDuration(project()));
    const path = [{ t: start, x: x / frame.width, y: y / frame.height }];
    let lost = false;
    for (let time = start + 0.15; time <= end && path.length < 2000; time += 0.15) {
      frame = await frameAt(time);
      const hit = find(frame, patch, x, y);
      if (hit.error > 35) { lost = true; break; }
      ({ x, y } = hit); path.push({ t: time, x: x / frame.width, y: y / frame.height });
    }
    t = start;
    layerEdit({ start: Math.min(project().overlay.start, start), path });
    say(lost ? `Lost the object after ${(path.at(-1).t - start).toFixed(1)}s. The layer stays at the last spot.` : 'Tracking done.');
  } catch (err) { say(err.message); }
  t = start; busy = false; show(); clock();
};
$('ostart').onclick = () => layerEdit({ start: t });
$('oend').onclick = () => layerEdit({ end: t });
$('oshape').onchange = e => layerEdit({ shape: e.target.value });
$('odel').onclick = () => textEdit(P.setOverlay, null);

// ---- freeze frame and photo length ----
$('freeze').onclick = async () => {
  if (busy) return;
  busy = true; stop();
  try {
    await show();
    const at = P.locate(project(), t), v = media.get(at.clip.source).video;
    await seekVideo(v, Math.min(at.sourceTime, v.duration - 0.03));
    const shot = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight });
    shot.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise(r => shot.toBlob(r, 'image/png'));
    const id = 'f' + Date.now().toString(36);
    await openImage(id, blob);
    history.apply(P.freezeFrame, id, { name: 'Freeze frame', width: shot.width, height: shot.height }, t);
    let kept = true;
    await kv('readwrite', s => s.put(blob, 'media:' + id)).catch(() => { kept = false; });
    selected = project().clips.find(c => c.source === id).id;
    say(kept ? 'Freeze frame added (2 seconds).' : 'Freeze frame added, but it could not be saved on this device.');
    changed();
  } catch (e) { say(e.message); }
  busy = false;
};
const stretch = d => { const c = current(); edit(P.trim, c.id, c.in, c.out + d); };
$('longer').onclick = () => stretch(1);
$('shorter').onclick = () => stretch(-1);

// ---- look, text, music, tabs ----
for (const k of ['brightness', 'contrast', 'saturation']) $(k).onchange = e => edit(P.setProps, selected, { [k]: +e.target.value });
for (const k of ['fadeIn', 'fadeOut']) $(k).onclick = () => edit(P.setProps, selected, { [k]: !current()[k] });
$('mono').onclick = () => edit(P.setProps, selected, { saturation: 0 });
$('normal').onclick = () => edit(P.setProps, selected, { brightness: 1, contrast: 1, saturation: 1 });
const step = d => { stop(); t = Math.min(Math.max(t + d, 0), P.totalDuration(project())); selected = P.locate(project(), t)?.clip.id; render(); show(); };
$('back').onclick = () => step(-1 / 30);
$('fwd').onclick = () => step(1 / 30);
const words = () => ({ text: $('words').value, position: $('pos').value, style: $('tstyle').value });
function textEdit(op, ...args) { // keeps the playhead where it is
  stop();
  try { history.apply(op, ...args); say('Saved on this device.'); render(); show(); save(); return true; } catch (e) { say(e.message); return false; }
}
$('tadd').onclick = () => {
  const total = P.totalDuration(project()), start = Math.max(0, Math.min(t, total - 0.5));
  if (textEdit(P.addText, { ...words(), start, end: Math.max(start + 0.5, Math.min(start + 3, total)) })) { textId = project().texts.at(-1).id; t = Math.min(start + 0.4, total); render(); show(); }
};
$('tsave').onclick = () => textEdit(P.updateText, textId, words());
$('tstart').onclick = () => textEdit(P.updateText, textId, { start: t });
$('tend').onclick = () => textEdit(P.updateText, textId, { end: t });
$('tdel').onclick = () => textEdit(P.removeText, textId);
$('mfile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; return addSong(f); };
async function addSong(f) {
  if (!f || busy || exporting) return;
  busy = true; stop(); say(`Opening ${f.name}…`);
  try {
    const id = 'm' + Date.now().toString(36);
    const el = await openMusic(id, f);
    history.apply(P.setMusic, { source: id, name: f.name, duration: el.duration, volume: 0.5 });
    let kept = true;
    await kv('readwrite', s => s.put(f, 'media:' + id)).catch(() => { kept = false; });
    say(kept ? 'Music added. It repeats to fill the video.' : 'Music added, but too big to save on this device.');
    render(); save();
  } catch (err) { say(`${f.name}: ${err.message}`); }
  busy = false;
}
$('mvol').onchange = e => textEdit(P.setMusic, { ...project().music, volume: +e.target.value });
$('mdel').onclick = () => textEdit(P.setMusic, null);
const openTab = name => document.querySelector(`[data-tab=${name}]`)?.click();
for (const tab of document.querySelectorAll('[data-tab]')) tab.onclick = () => {
  // Library and Studio do not need the video preview, so they get the whole screen.
  document.querySelector('main').classList.toggle('roomy', ['lib', 'studio'].includes(tab.dataset.tab));
  for (const x of document.querySelectorAll('[data-tab]')) x.setAttribute('aria-pressed', x === tab);
  for (const x of document.querySelectorAll('[data-panel]')) x.hidden = x.dataset.panel !== tab.dataset.tab;
};

// ---- export ----
async function exportVideo() {
  if (!window.MediaRecorder || !canvas.captureStream) return say('This browser cannot export video. Try current Chrome or Safari.');
  unlockAudio(); stop();
  const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    .find(x => MediaRecorder.isTypeSupported(x));
  if (!type) return say('No supported video format for export.');
  exporting = true; render(); $('result').replaceChildren();
  say('Exporting in real time. Keep this screen open.');
  let stream, rec, ok = false, hidden = false;
  const onHide = () => { if (document.hidden) { hidden = true; stop(); } };
  document.addEventListener('visibilitychange', onHide);
  const chunks = [];
  try {
    t = 0; size(); await prepareReverse(); say('Exporting in real time. Keep this screen open.'); await show();
    stream = canvas.captureStream(30);
    recOut.stream.getAudioTracks().forEach(a => stream.addTrack(a));
    rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: { 240: 8e5, 360: 1.5e6, 720: 5e6, 1080: 8e6, 1440: 16e6, 2160: 35e6 }[$('res').value] });
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.start(1000); rec.pause();
    ok = await play(rec);
  } catch (e) { say('Export failed: ' + e.message); stop(); }
  if (rec && rec.state !== 'inactive') { const done = new Promise(r => { rec.onstop = r; }); rec.stop(); await done; }
  stream?.getVideoTracks().forEach(x => x.stop());
  document.removeEventListener('visibilitychange', onHide);
  exporting = false; render();
  if (hidden) return say('Export stopped because the screen was left. Tap Export to try again.');
  if (ok && chunks.length) offer(new Blob(chunks, { type: type.split(';')[0] }));
}
async function offer(blob) {
  const name = 'simopos-video.' + (blob.type.includes('mp4') ? 'mp4' : 'webm');
  const v = document.createElement('video'); v.controls = true; v.playsInline = true; v.src = URL.createObjectURL(blob);
  const b = document.createElement('button'); b.className = 'pri'; b.textContent = `Save ${name} (${(blob.size / 1e6).toFixed(1)} MB)`;
  b.onclick = () => saveFile(name, blob);
  const send = Object.assign(document.createElement('button'), { textContent: 'Send' });
  send.onclick = () => share({ say, saveFile }, name, blob);
  const row = document.createElement('div'); row.className = 'row'; row.append(b, send);
  openTab('export'); $('result').replaceChildren(v, row); say('Export finished. Play it below, then save.');
}
$('export').onclick = () => exportVideo();

async function fastExport() {
  if (busy || exporting) return;
  unlockAudio(); stop(); size();
  const no = await F.whyNot(project(), canvas.width, canvas.height);
  if (no) return say(no);
  exporting = true; render(); $('result').replaceChildren();
  let hidden = false, done;
  const onHide = () => { if (document.hidden) { hidden = true; stop(); } };
  document.addEventListener('visibilitychange', onHide);
  try {
    say('Mixing the sound…');
    const sound = await F.mixSound(project(), media);
    say('Fast export running. Keep this screen open.');
    t = 0; await prepareReverse(); await show();
    const enc = F.encoder(canvas, { 240: 8e5, 360: 1.5e6, 720: 5e6, 1080: 8e6, 1440: 16e6, 2160: 35e6 }[$('res').value]);
    const total = P.totalDuration(project());
    const ok = await play(null, enc);
    if (enc.failure) throw enc.failure;
    if (ok) done = await enc.finish(total, sound);
  } catch (e) { say('Fast export failed: ' + e.message + ' Use Export instead.'); stop(); }
  for (const m of media.values()) if (m.video) m.video.playbackRate = 1;
  document.removeEventListener('visibilitychange', onHide);
  exporting = false; render();
  if (hidden) return say('Export stopped because the screen was left. Try again.');
  if (!done) return;
  offer(done.blob);
  if (done.fps < 20) say(`Finished, but this phone only managed ${Math.round(done.fps)} pictures a second. Use Export for smoother video.`);
}
$('fast').onclick = () => fastExport();

// ---- built-in music and auto edit ----
async function addBuiltIn(style) {
  const rate = 22050, blob = new Blob([T.wav([makeTrack(style, rate)], rate)], { type: 'audio/wav' });
  const id = 'b' + Date.now().toString(36);
  const el = await openMusic(id, blob);
  history.apply(P.setMusic, { source: id, name: `${STYLES[style].name} (SimoPos music)`, duration: el.duration, volume: 0.5 });
  await kv('readwrite', s => s.put(blob, 'media:' + id)).catch(() => {});
}
$('usemusic').onclick = () => tool('Making music…', async () => { await addBuiltIn($('style').value); render(); save(); say('Music added. Tap Play to hear it.'); });
$('autoedit').onclick = () => tool('Editing for you…', async () => {
  history.apply(p => ({ ...p, clips: p.clips.map((c, i) => ({ ...c, dissolve: i > 0, fadeIn: i === 0, fadeOut: i === p.clips.length - 1,
    zoom: p.sources[c.source].kind === 'image' ? (i % 2 ? 'out' : 'in') : c.zoom })) }));
  if (!project().music) await addBuiltIn($('style').value);
  t = 0; changed(); say('Done: transitions, fades, photo zoom and music. Tap Play, or Undo to remove.');
});

// ---- tools ----
async function saveFile(name, blob) {
  try {
    const d = window.claude?.use ? await window.claude.use('downloads') : null;
    if (d) await d.save({ filename: name, data: blob });
    else if (window.claude?.use) return say('Saving is not available in this view. Open the page in your own account.');
    else Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }).click();
    say('Save requested. Check your downloads.');
  } catch (e) { say('Not saved: ' + (e.message || e.code || 'declined')); }
}
const ready = (name, blob) => { // saving needs its own tap after slow work
  const b = Object.assign(document.createElement('button'), { className: 'pri', textContent: `Save ${name}` });
  b.onclick = () => saveFile(name, blob);
  openTab('export'); $('result').replaceChildren(b); say('Ready. Tap Save below.');
};
async function tool(label, work) {
  if (busy || exporting) return;
  busy = true; stop(); say(label);
  try { await work(); } catch (e) { say(e.message); }
  busy = false;
}
async function soundOf(c) {
  const blob = media.get(c.source)?.blob;
  if (!blob || project().sources[c.source].kind === 'image') throw new Error('This clip has no sound');
  if (project().sources[c.source].duration > 600) throw new Error('This works on videos up to 10 minutes');
  const ctx = new OfflineAudioContext(1, 1, 44100);
  try { return await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { throw new Error('No readable sound in this video'); }
}
$('silence').onclick = () => tool('Listening for quiet parts…', async () => {
  const c = current(), sound = await soundOf(c);
  const before = P.clipDuration(c), ranges = T.loudRanges(sound.getChannelData(0), sound.sampleRate, c.in, c.out);
  edit(T.keepRanges, c.id, ranges);
  const kept = ranges.reduce((s, [a, b]) => s + (b - a) / c.speed, 0);
  say(`Removed ${(before - kept).toFixed(1)}s of quiet. Tap Undo to bring it back.`);
});
$('wav').onclick = () => tool('Taking the sound out…', async () => {
  const c = current(), sound = await soundOf(c), a = Math.floor(c.in * sound.sampleRate), b = Math.floor(c.out * sound.sampleRate);
  const channels = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, i) => sound.getChannelData(i).subarray(a, b));
  ready('simopos-sound.zip', new Blob(T.zip('sound.wav', T.wav(channels, sound.sampleRate))));
});
function sample(v, w, h) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), cg = c.getContext('2d', { willReadFrequently: true });
  cg.drawImage(v, 0, 0, w, h);
  const d = cg.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
  return out;
}
$('scenes').onclick = () => tool('Looking for scene changes…', async () => {
  const c = current(), v = media.get(c.source)?.video;
  if (!v || c.out - c.in > 300) throw new Error('Choose a video clip up to 5 minutes');
  const cuts = [];
  let last;
  for (let s = c.in; s < c.out - 0.05; s += 0.2) {
    await seekVideo(v, s);
    const now = sample(v, 64, 36);
    if (last && now.reduce((sum, x, i) => sum + Math.abs(x - last[i]), 0) / now.length > 35) cuts.push(s);
    last = now;
  }
  edit(T.splitAtSources, c.id, cuts);
});
$('auto').onclick = () => tool('Checking colour…', async () => {
  const c = current(), m = media.get(c.source), v = m.video ?? m.image;
  if (m.video) await seekVideo(v, (c.in + c.out) / 2);
  edit(P.setProps, c.id, T.autoLevels(sample(v, 64, 36)));
});
$('shot').onclick = () => tool('Saving this frame…', async () => {
  await show(); const at = P.locate(project(), t); paint(at.clip);
  ready('simopos-frame.png', await new Promise(r => canvas.toBlob(r, 'image/png')));
});
$('srtout').onclick = () => {
  const text = T.toSrt(project().texts);
  if (!text) return say('Add some captions first.');
  ready('captions.srt.txt', new Blob([text])); say('Ready. After saving, remove ".txt" from the name to get an .srt file.');
};
$('srtin').onchange = e => tool('Reading captions…', async () => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const found = T.parseSrt(await f.text()).slice(0, 500);
  if (!found.length) throw new Error('No captions found. Use an SRT file.');
  textEdit(p => found.reduce((q, x) => P.addText(q, x), p));
  say(`Added ${found.length} captions.`);
});
$('backup').onclick = () => ready('simopos-project.json', new Blob([JSON.stringify(project())]));
$('restore').onchange = e => tool('Opening backup…', async () => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const p = P.validate(P.migrate(JSON.parse(await f.text())));
  const needed = [...p.clips, p.logo, p.backdrop, p.voice, p.music, p.overlay].filter(Boolean);
  if (needed.some(x => !media.has(x.source))) throw new Error('This backup needs its videos, which are not on this page. Backups hold edits only.');
  history.apply(() => p); changed(); say('Backup restored.');
});
document.addEventListener('keydown', e => {
  if (e.target.matches('input, select, textarea, button')) return;
  const id = e.key === ' ' ? 'play' : e.key === 's' ? 'split' : e.key === 'ArrowLeft' ? 'back' : e.key === 'ArrowRight' ? 'fwd'
    : (e.ctrlKey || e.metaKey) && e.key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : e.key === 'Delete' ? 'del' : null;
  if (id) { e.preventDefault(); $(id).click(); }
});

studioUi({ say, saveFile });
styleUi({ say });
infoUi({ say });
chatsUi({ say });
mapsUi({ say });
checkUi({ say });

// ---- library ----
libraryUi({ say, saveFile, addToProject: f => {
  if (!f.type.startsWith('audio/')) return addMedia([f]);
  if (!project().clips.length) return say('Add a video or photo first, then this sound.');
  return addSong(f);
} });

// ---- recover last session ----
(async () => {
  if (!canFilter) $('nofilter').hidden = false;
  size(); render(); paint();
  try {
    const stored = await kv('readonly', s => s.get('project'));
    if (!stored) return;
    const saved = P.validate(P.migrate(stored));
    busy = true;
    for (const id of new Set([...saved.clips, saved.logo, saved.backdrop].filter(Boolean).map(c => c.source))) {
      const blob = await kv('readonly', s => s.get('media:' + id));
      if (!blob) throw new Error('a file was not stored');
      await open(id, blob);
    }
    if (saved.music) {
      const blob = await kv('readonly', s => s.get('media:' + saved.music.source));
      if (!blob) throw new Error('the music was not stored');
      await openMusic(saved.music.source, blob);
    }
    for (const [extra, load] of [[saved.voice, openMusic], [saved.overlay, open]]) {
      if (!extra) continue;
      const blob = await kv('readonly', s => s.get('media:' + extra.source));
      if (!blob) throw new Error('a file was not stored');
      const el = await load(extra.source, blob);
      if (load === openMusic) el.loop = false;
      else if (extra.kind === 'video') { el.muted = el.loop = true; media.get(extra.source).silent = true; }
    }
    history.reset(saved); changed(); say('Your last project was restored.');
  } catch (e) { say('Could not restore the last project: ' + e.message); }
  finally { busy = false; }
})();

// Lets the hosted website install as an app and open offline.
if ('serviceWorker' in navigator) {
  const updating = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) say('SimoPos was updated. Close it and open it again.'); });
  navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
}
