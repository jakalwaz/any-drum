// Everything about outlines: the ready-made ones, cleaning up a drawn line, checking it, and packing it into the address.
// An outline is an array of [x, y] with y up, counter-clockwise, area 1 and its middle at the origin.

export const MAX_POINTS = 96;

export const area = (p) => p.reduce((s, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return s + x * b - a * y; }, 0) / 2;

export function normalise(p) {
  const A = area(p), pts = A < 0 ? [...p].reverse() : p, k = 1 / Math.sqrt(Math.abs(A));
  let cx = 0, cy = 0;
  pts.forEach(([x, y], i) => { const [a, b] = pts[(i + 1) % pts.length], c = x * b - a * y; cx += (x + a) * c; cy += (y + b) * c; });
  const s = 6 * Math.abs(A);
  return pts.map(([x, y]) => [(x - cx / s) * k, (y - cy / s) * k]);
}

export function inside(p, x, y) {
  let odd = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[i], [bx, by] = p[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}

export function edgeDistance(p, x, y) {
  let best = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[j], dx = p[i][0] - ax, dy = p[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
  }
  return Math.sqrt(best);
}

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const between = (a, b, p) => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
export function segmentsMeet(a, b, c, d) {
  const s = cross(a, b, c), t = cross(a, b, d), u = cross(c, d, a), v = cross(c, d, b);
  if (s * t < 0 && u * v < 0) return true;
  return (s === 0 && between(a, b, c)) || (t === 0 && between(a, b, d)) || (u === 0 && between(c, d, a)) || (v === 0 && between(c, d, b));
}
export function crossesItself(p) {
  const n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (segmentsMeet(p[i], p[i + 1], p[j], p[(j + 1) % n])) return true;
  }
  return false;
}

// Largest circle that fits, by a coarse grid and then a finer look around the best spot.
export function widestSpot(p) {
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  let x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, best = { x: 0, y: 0, r: 0 };
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
      const x = x0 + (w * i) / 24, y = y0 + (h * j) / 24;
      if (!inside(p, x, y)) continue;
      const r = edgeDistance(p, x, y);
      if (r > best.r) best = { x, y, r };
    }
    w /= 8; h /= 8; x0 = best.x - w / 2; y0 = best.y - h / 2;
  }
  return best;
}

export const PROBLEMS = {
  open: 'The ends of your line are too far apart. Finish close to where you started.',
  crossing: 'The line crosses itself, so there is no single skin to stretch. Draw one loop without crossings.',
  tiny: 'That shape is too small to stretch a skin over. Draw it bigger.',
  thin: 'That shape is too thin to ring. Give it some width.',
  broken: 'This link does not hold a complete drum, so here is a cat instead.',
};

export function problemWith(p) {
  if (p.length < 3 || p.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y)) || Math.abs(area(p)) < 1e-9) return 'thin';
  if (crossesItself(p)) return 'crossing';
  return widestSpot(p).r / Math.sqrt(Math.abs(area(p))) < 0.13 ? 'thin' : null;
}

const lengthOf = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
function resample(p, n) { // closed line, n evenly spaced points
  const loop = [...p, p[0]], step = lengthOf(loop) / n, out = [];
  let i = 0, left = 0;
  for (let k = 0; k < n; k++) {
    let need = k * step - left;
    for (;;) {
      const d = Math.hypot(loop[i + 1][0] - loop[i][0], loop[i + 1][1] - loop[i][1]);
      if (need <= d || i === loop.length - 2) { const t = d ? Math.min(1, need / d) : 0; out.push([loop[i][0] + t * (loop[i + 1][0] - loop[i][0]), loop[i][1] + t * (loop[i + 1][1] - loop[i][1])]); break; }
      need -= d; left += d; i++;
    }
  }
  return out;
}
function thinOut(p, tol) { // Douglas-Peucker on an open line
  if (p.length < 3) return p;
  const [a, b] = [p[0], p.at(-1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = len > 1e-9 ? Math.abs(cross(a, b, p[i])) / len : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]); if (d > far) { far = d; at = i; } }
  return far <= tol ? [a, b] : [...thinOut(p.slice(0, at + 1), tol).slice(0, -1), ...thinOut(p.slice(at), tol)];
}

// Raw pointer positions in, { outline } or { problem } out. minSize is in the same units as the line.
export function fromStroke(raw, minSize = 70) {
  let p = raw.filter((q, i) => !i || Math.hypot(q[0] - raw[i - 1][0], q[1] - raw[i - 1][1]) > 0.5);
  const box = [0, 1].map((k) => Math.max(...p.map((q) => q[k])) - Math.min(...p.map((q) => q[k])));
  if (p.length < 4 || Math.max(...box) < minSize) return { problem: 'tiny' };
  // People overshoot the start. If the last part crosses the first part, keep only the loop between.
  const total = lengthOf(p), run = [0];
  for (let i = 1; i < p.length; i++) run.push(run[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  trim: for (let i = 0; i < p.length - 1 && run[i] < total * 0.15; i++) for (let j = p.length - 2; j > i + 1 && run[j + 1] > total * 0.85; j--) {
    if (segmentsMeet(p[i], p[i + 1], p[j], p[j + 1])) { p = p.slice(i + 1, j + 1); break trim; }
  }
  if (Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) > 0.28 * Math.hypot(...box)) return { problem: 'open' };
  const n = 240, even = resample(p, n);
  if (crossesItself(even)) return { problem: 'crossing' };
  const size = Math.hypot(...box), calm = even.map((q, i) => [0, 1].map((k) => (even[(i + n - 1) % n][k] + 2 * q[k] + even[(i + 1) % n][k]) / 4));
  // Start the clean-up at the point furthest from the middle, which is a real corner if there is one.
  const mid = [0, 1].map((k) => calm.reduce((s, q) => s + q[k], 0) / n);
  const from = calm.reduce((b, q, i) => (Math.hypot(q[0] - mid[0], q[1] - mid[1]) > Math.hypot(calm[b][0] - mid[0], calm[b][1] - mid[1]) ? i : b), 0);
  const turned = [...calm.slice(from), ...calm.slice(0, from + 1)];
  let tol = size * 0.001, out;
  do { out = thinOut(turned, tol).slice(0, -1); tol *= 1.3; } while (out.length > MAX_POINTS);
  const problem = Math.sqrt(Math.abs(area(out))) < minSize * 0.35 ? (problemWith(out) ?? 'tiny') : problemWith(out);
  if (problem) return { problem };
  // Where the line was and how big, so the drum can grow out of the very line that was drawn.
  const outline = normalise(out), scale = Math.sqrt(Math.abs(area(out))), same = area(out) > 0 ? out[0] : out.at(-1);
  return { outline, scale, centre: same.map((v, k) => v - scale * outline[0][k]) };
}

// ---- address -------------------------------------------------------------------------------------------------
// #1.<size>.<tightness>.<ring>.<stick>.<skin>.<points>, each point 12 + 12 bits in four base64url characters.
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const SPAN = 6; // outlines have area 1; anything wider than this is not a drum we would have made
export function pack(outline, settings) {
  const n = (v) => Math.max(0, Math.min(4095, Math.round((v / SPAN + 0.5) * 4095)));
  const pts = outline.map((p) => p.map((v) => DIGITS[n(v) >> 6] + DIGITS[n(v) & 63]).join('')).join('');
  return `1.${settings.join('.')}.${pts}`;
}
export function unpack(text) {
  const m = /^#?1\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d)\.([\w-]{12,384})$/.exec(text);
  if (!m || m[6].length % 4) return null;
  const settings = m.slice(1, 6).map(Number);
  if (settings.slice(0, 4).some((v) => v > 100)) return null;
  const v = [...m[6]].map((c) => DIGITS.indexOf(c)), pts = [];
  for (let i = 0; i < v.length; i += 4) pts.push([(((v[i] << 6) | v[i + 1]) / 4095 - 0.5) * SPAN, (((v[i + 2] << 6) | v[i + 3]) / 4095 - 0.5) * SPAN]);
  const clean = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return p[0] !== q[0] || p[1] !== q[1]; });
  return problemWith(clean) ? null : { outline: normalise(clean), settings };
}

// ---- ready-made shapes ---------------------------------------------------------------------------------------
export const ring = (n, f = () => 1) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI, r = f(a, i); return [r * Math.cos(a), r * Math.sin(a)]; });
const arc = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => { const a = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [6.2 * Math.cos(a), 0.4 + 5.6 * Math.sin(a)]; });
export const PRESETS = {
  star: { name: 'Star', points: ring(10, (_, i) => (i % 2 ? 0.52 : 1)).map(([x, y]) => [-y, x]) },
  circle: { name: 'Circle', points: ring(96) },
  cat: { name: 'Cat', points: [...arc(16, -196, 40), [-5.9, 8.4], [-5.2, 8.5], ...arc(116, 64, 8), [5.2, 8.5], [5.9, 8.4]] },
  bolt: { name: 'Lightning', points: [[1.2, 6], [-3.6, -0.9], [-0.7, -0.9], [-2.4, -6.4], [3.7, 1.4], [0.7, 1.4], [3.4, 6]] },
  ell: { name: 'L shape', points: [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]] },
  heart: { name: 'Heart', points: Array.from({ length: 72 }, (_, i) => { const t = (i / 72) * 2 * Math.PI; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; }) },
  // Gordon, Webb and Wolpert 1992: seven equal right triangles, put together in two ways.
  twinA: { name: 'Twin one', points: [[0, 0], [0, 1], [2, 3], [2, 2], [3, 2], [2, 1], [1, 1], [1, 0]] },
  twinB: { name: 'Twin two', points: [[1, 0], [0, 1], [0, 2], [2, 2], [2, 3], [3, 2], [2, 1], [1, 1]] },
};
