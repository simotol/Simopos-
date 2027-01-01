// Motion tracking by template matching on grayscale frames {data, width, height}.
export const HALF = 8; // the patch is 17 x 17 pixels
export function cut(frame, x, y) {
  const out = new Float32Array((HALF * 2 + 1) ** 2);
  let i = 0;
  for (let dy = -HALF; dy <= HALF; dy++) for (let dx = -HALF; dx <= HALF; dx++) out[i++] = frame.data[(y + dy) * frame.width + x + dx];
  return out;
}
/** Best match for the patch near (x, y). error is the mean brightness difference, 0..255. */
export function find(frame, patch, x, y, radius = 16) {
  let best = { x, y, error: Infinity };
  const { data, width, height } = frame;
  for (let cy = Math.max(HALF, y - radius); cy <= Math.min(height - HALF - 1, y + radius); cy++)
    for (let cx = Math.max(HALF, x - radius); cx <= Math.min(width - HALF - 1, x + radius); cx++) {
      let sum = 0, i = 0;
      for (let dy = -HALF; dy <= HALF; dy++) for (let dx = -HALF; dx <= HALF; dx++) sum += Math.abs(data[(cy + dy) * width + cx + dx] - patch[i++]);
      const error = sum / patch.length + Math.hypot(cx - x, cy - y) * 0.01;
      if (error < best.error) best = { x: cx, y: cy, error };
    }
  return best;
}
