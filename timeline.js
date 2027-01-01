// Track view: one row each for video, top layer, text, voice and music.
import * as P from './project.js';

const PX = 36; // pixels per second
let head;
export function setPlayhead(t) { if (head) head.style.left = `${t * PX}px`; }

export function drawTracks(el, project, { selected, textId, locked, onClip, onText, onPick, onMove, onSeek }) {
  const total = P.totalDuration(project);
  el.hidden = !project.clips.length;
  const inner = document.createElement('div');
  inner.className = 'lanes'; inner.style.width = `${Math.max(total, 1) * PX + 60}px`;
  inner.onclick = e => { if (e.target.classList.contains('lane') || e.target === inner) onSeek(Math.min(total, Math.max(0, (e.clientX - inner.getBoundingClientRect().left) / PX))); };
  const lane = label => { const d = document.createElement('div'); d.className = 'lane'; d.dataset.label = label; inner.append(d); return d; };
  const block = (row, kind, name, start, end, { on, tap, move } = {}) => {
    const b = document.createElement('button');
    b.className = `blk ${kind}`; b.textContent = name; b.disabled = locked;
    b.style.left = `${start * PX}px`; b.style.width = `${Math.max(14, (end - start) * PX - 2)}px`;
    if (on) b.setAttribute('aria-pressed', 'true');
    if (move) drag(b, start, Math.max(0, total - Math.min(end - start, total)), move, tap);
    else b.onclick = () => tap?.();
    row.append(b);
  };
  const clips = lane('Video');
  let at = 0;
  project.clips.forEach((c, i) => {
    const s = at; at += P.clipDuration(c);
    block(clips, 'v', `${i + 1}`, s, at, { on: c.id === selected, tap: () => onClip(c.id, s) });
  });
  const o = project.overlay;
  if (o) block(lane('Layer'), 'o', o.name, o.start, Math.min(o.end, total), { tap: () => onPick('layer', o.start), move: s => onMove('layer', null, s) });
  const ends = []; // overlapping captions go on separate rows
  const rows = [];
  for (const x of [...project.texts].sort((a, b) => a.start - b.start)) {
    let i = ends.findIndex(e => e <= x.start);
    if (i < 0) { i = ends.length; rows.push(lane('Text')); }
    ends[i] = x.end;
    block(rows[i], 't', x.text, x.start, Math.min(x.end, total), { on: x.id === textId, tap: () => onText(x.id), move: s => onMove('text', x.id, s) });
  }
  const v = project.voice;
  if (v) block(lane('Voice'), 'n', v.name, v.start, Math.min(v.start + v.duration, total), { tap: () => onPick('layer-none', v.start), move: s => onMove('voice', null, s) });
  if (project.music) block(lane('Music'), 'm', project.music.name, 0, total, { tap: () => onPick('music', 0) });
  head = document.createElement('div'); head.className = 'head'; inner.append(head);
  const scroll = el.scrollLeft;
  el.replaceChildren(inner); el.scrollLeft = scroll;
}

// Drag sideways to move a block; a tap without movement selects it.
function drag(b, start, max, move, tap) {
  b.classList.add('movable');
  let from = null, now = start;
  b.onpointerdown = e => { from = e.clientX; now = start; b.setPointerCapture(e.pointerId); };
  b.onpointermove = e => {
    if (from === null) return;
    const d = e.clientX - from;
    if (Math.abs(d) < 6 && now === start) return;
    now = Math.round(Math.min(max, Math.max(0, start + d / PX)) * 10) / 10;
    b.style.left = `${now * PX}px`;
  };
  b.onpointerup = () => { if (from === null) return; from = null; if (now === start) tap?.(); else move(now); };
  b.onpointercancel = () => { from = null; b.style.left = `${start * PX}px`; };
  b.onclick = e => { if (e.detail === 0) tap?.(); }; // keyboard
}
