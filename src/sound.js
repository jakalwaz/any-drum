// From mode shapes to air: real-world units, one hit, a mixed loop, and WAV files.

export const SKINS = [ // weight in kg per square metre; loss: how much sooner the high tones die
  { name: 'Plastic', weight: 0.35, loss: 0.1 },
  { name: 'Calfskin', weight: 0.5, loss: 0.32 },
  { name: 'Rubber', weight: 1.3, loss: 1.1 },
  { name: 'Steel', weight: 0.78, loss: 0.012 },
];
const curve = (lo, hi) => (v) => lo * (hi / lo) ** (v / 100);
export const cmAcross = curve(14, 80); // width of a round drum with the same area
export const pull = curve(150, 9000); // newtons per metre
export const ringSeconds = curve(0.12, 5); // until the lowest tone is 60 dB down
export const contact = curve(0.13, 0.008); // how wide the stick lands, for a drum of area 1
export const START = [48, 52, 58, 66, 0]; // size, tightness, ring, stick, skin

export function voice(lambda, [size, tight, ring, stick, skin]) {
  const { weight, loss } = SKINS[skin] ?? SKINS[0], unit = (cmAcross(size) / 100) * (Math.sqrt(Math.PI) / 2), speed = Math.sqrt(pull(tight) / weight), s = contact(stick);
  const hz = Float64Array.from(lambda, (l) => (speed * Math.sqrt(l)) / (2 * Math.PI * unit));
  return {
    hz,
    decay: hz.map((f) => (6.908 / ringSeconds(ring)) * (1 + loss * (f / hz[0] - 1))),
    // A stick has a width, so it cannot push ripples smaller than itself.
    push: Float64Array.from(lambda, (l) => Math.exp((-l * s * s) / 2) * (lambda[0] / l) ** 0.25),
  };
}

// strengths: value of each mode where the stick lands. full: the same at the liveliest spot, which sets the loudness.
export function renderHit(v, strengths, full, rate = 44100) {
  const nyquist = rate * 0.45, seconds = Math.min(7, 7.6 / v.decay[0]), out = new Float32Array(Math.ceil(seconds * rate));
  const gain = 1.5 / full.reduce((s, a, i) => s + Math.abs(a * v.push[i]), 0);
  v.hz.forEach((f, i) => {
    const a = strengths[i] * v.push[i] * gain;
    if (f > nyquist || Math.abs(a) < 1e-5) return;
    const w = (2 * Math.PI * f) / rate, r = Math.exp(-v.decay[i] / rate), c = 2 * r * Math.cos(w), rr = r * r, n = Math.min(out.length, Math.ceil((7.6 / v.decay[i]) * rate));
    let y1 = 0, y2 = (-a * Math.sin(w)) / r; // rings as a sin(wt) e^(-dt), starting from silence
    for (let k = 0; k < n; k++) { out[k] += y1; const y = c * y1 - rr * y2; y2 = y1; y1 = y; }
  });
  const fade = Math.min(400, out.length);
  for (let k = 0; k < fade; k++) out[out.length - 1 - k] *= k / fade;
  return out;
}

// Straight up to 0.6, then bends, and never passes 0.92. Used live and in saved files.
export const limit = (x) => { const a = Math.abs(x); return a <= 0.6 ? x : Math.sign(x) * (0.6 + 0.32 * Math.tanh((a - 0.6) / 0.32)); };

export const STEPS = 16;
export const stepSeconds = (tempo) => 60 / tempo / 4;
export function mixLoop(tracks, tempo, rate = 44100, bars = 2) { // tails wrap round, so the file loops cleanly
  const one = stepSeconds(tempo) * rate, n = Math.round(one * STEPS * bars), out = new Float32Array(n);
  for (const { sample, steps } of tracks) for (let b = 0; b < bars; b++) steps.forEach((on, s) => {
    if (!on) return;
    const at = Math.round((b * STEPS + s) * one);
    for (let k = 0; k < sample.length; k++) out[(at + k) % n] += sample[k] * 0.8;
  });
  return out;
}

export function wav(samples, rate = 44100) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2)), word = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  word(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.round(limit(x) * 32767), true));
  return v.buffer;
}

const NAMES = ['C', 'C sharp', 'D', 'E flat', 'E', 'F', 'F sharp', 'G', 'A flat', 'A', 'B flat', 'B'];
export const noteName = (hz) => { const n = Math.round(69 + 12 * Math.log2(hz / 440)); return `${NAMES[((n % 12) + 12) % 12]} ${Math.floor(n / 12) - 1}`; };
