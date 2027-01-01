// Original music made by code, so there are no licences to pay or copyright claims on borrowed songs.
export const STYLES = {
  happy: { name: 'Happy', bpm: 112, chords: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], kick: [0, 2], hat: true, lead: true },
  calm: { name: 'Calm', bpm: 72, chords: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]], kick: [], hat: false, lead: true },
  dramatic: { name: 'Dramatic', bpm: 90, chords: [[-3, 0, 4], [-7, -3, 0], [0, 4, 7], [-5, -1, 2]], kick: [0, 1, 2, 3], hat: false, lead: false },
  dance: { name: 'Dance', bpm: 124, chords: [[-3, 0, 4], [5, 9, 12], [0, 4, 7], [7, 11, 14]], kick: [0, 1, 2, 3], hat: true, lead: true },
};
const hz = semitone => 261.63 * 2 ** (semitone / 12);
/** Mono samples of a loop: 4 chords, 2 bars each. The same style always gives the same result. */
export function makeTrack(style, rate = 22050) {
  const s = STYLES[style];
  if (!s) throw new Error('Unknown music style');
  const beat = 60 / s.bpm, out = new Float32Array(Math.round(beat * 32 * rate));
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const add = (at, length, level, wave) => {
    const start = Math.round(at * rate), n = Math.round(length * rate);
    for (let i = 0; i < n && start + i < out.length; i++) {
      const t = i / rate, envelope = Math.min(1, t / 0.02, (length - t) / Math.min(0.2, length / 2));
      out[start + i] += wave(t) * level * envelope;
    }
  };
  const tone = f => t => Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t);
  s.chords.forEach((chord, c) => {
    const at = c * 8 * beat;
    for (const note of chord) add(at, 8 * beat, 0.07, tone(hz(note)));
    for (let b = 0; b < 8; b++) {
      add(at + b * beat, beat * 0.8, 0.16, tone(hz(chord[0] - 24)));
      if (s.kick.includes(b % 4)) add(at + b * beat, 0.18, 0.4, t => Math.sin(2 * Math.PI * (50 * t + 4 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 14));
      if (s.hat) add(at + (b + 0.5) * beat, 0.05, 0.06, () => random() * 2 - 1);
      if (s.lead) add(at + b * beat, beat * 0.9, 0.09, tone(hz(chord[Math.floor(random() * chord.length)] + 12)));
    }
  });
  return out;
}
