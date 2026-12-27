// The drum equation: find u and lambda with -laplace(u) = lambda u inside and u = 0 on the edge.
// Quadratic finite elements, then block Lanczos on the inverse, so the lowest notes come out first.
import { makeMesh } from './mesh.js';

export const MODES = 64;
const H = 0.032; // triangle size for an outline of area 1
const BLOCK = 4; // found together, so repeated notes (a circle has many) are not missed

function quadratic({ pts, tris, edgeCount }) { // add a node in the middle of every side
  const nodes = pts.map((p) => [...p]), mids = new Map(), uses = new Map(), fixed = new Set(Array(edgeCount).keys());
  const six = tris.map((t) => {
    const m = [0, 1, 2].map((k) => {
      const a = t[k], b = t[(k + 1) % 3], key = Math.min(a, b) * 1e6 + Math.max(a, b);
      if (!mids.has(key)) { mids.set(key, nodes.length); nodes.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2]); }
      uses.set(key, (uses.get(key) ?? 0) + 1);
      return mids.get(key);
    });
    return [...t, ...m];
  });
  for (const [key, n] of uses) if (n === 1) fixed.add(mids.get(key));
  return { nodes, six, fixed };
}

const MASS = [[6, -1, -1, 0, -4, 0], [-1, 6, -1, 0, 0, -4], [-1, -1, 6, -4, 0, 0], [0, 0, -4, 32, 16, 16], [-4, 0, 0, 16, 32, 16], [0, -4, 0, 16, 16, 32]];
function element(p) {
  const [a, b, c] = p, A2 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const g = [[b[1] - c[1], c[0] - b[0]], [c[1] - a[1], a[0] - c[0]], [a[1] - b[1], b[0] - a[0]]].map((v) => v.map((x) => x / A2));
  const K = Array.from({ length: 6 }, () => Array(6).fill(0));
  for (const l of [[0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) { // exact for this degree
    const d = [0, 1, 2].map((i) => g[i].map((x) => (4 * l[i] - 1) * x));
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; d.push([0, 1].map((k) => 4 * (l[i] * g[j][k] + l[j] * g[i][k]))); }
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) K[i][j] += (A2 / 6) * (d[i][0] * d[j][0] + d[i][1] * d[j][1]);
  }
  return { K, M: MASS.map((r) => r.map((x) => (x * A2) / 360)) };
}

function narrowOrder(near) { // reverse Cuthill-McKee: neighbours get close numbers, which keeps the factor small
  const n = near.length, spread = (from) => { const seen = new Uint8Array(n), out = [from]; seen[from] = 1; for (let i = 0; i < out.length; i++) for (const b of [...near[out[i]].keys()].sort((x, y) => near[x].size - near[y].size)) if (!seen[b]) { seen[b] = 1; out.push(b); } return out; };
  let order = spread(0);
  for (let i = 0; i < 3; i++) order = spread(order.at(-1));
  if (order.length < n) throw new Error('This outline falls into separate pieces.');
  return order.reverse();
}

function assemble(nodes, six, fixed) {
  const id = new Int32Array(nodes.length).fill(-1), free = nodes.map((_, i) => i).filter((i) => !fixed.has(i));
  free.forEach((v, i) => { id[v] = i; });
  const near = free.map(() => new Map());
  for (const t of six) {
    const { K, M } = element(t.slice(0, 3).map((i) => nodes[i]));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      const a = id[t[i]], b = id[t[j]];
      if (a < 0 || b < 0) continue;
      const e = near[a].get(b) ?? [0, 0]; e[0] += K[i][j]; e[1] += M[i][j]; near[a].set(b, e);
    }
  }
  const order = narrowOrder(near), place = new Int32Array(order.length);
  order.forEach((v, i) => { place[v] = i; });
  const start = [0], col = [], stiff = [], mass = [];
  for (const v of order) { for (const [b, [k, m]] of near[v]) { col.push(place[b]); stiff.push(k); mass.push(m); } start.push(col.length); }
  return { n: order.length, where: order.map((v) => free[v]), start: Int32Array.from(start), col: Int32Array.from(col), stiff: Float64Array.from(stiff), mass: Float64Array.from(mass) };
}

export function times({ n, start, col }, values, x) {
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = start[i]; k < start[i + 1]; k++) s += values[k] * x[col[k]]; y[i] = s; }
  return y;
}

function factor({ n, start, col, stiff }) { // Cholesky, each row stored from its first non-zero
  const first = new Int32Array(n), at = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) { let f = i; for (let k = start[i]; k < start[i + 1]; k++) f = Math.min(f, col[k]); first[i] = f; at[i + 1] = at[i] + i - f + 1; }
  const L = new Float64Array(at[n]);
  for (let i = 0; i < n; i++) {
    const oi = at[i] - first[i];
    for (let k = start[i]; k < start[i + 1]; k++) if (col[k] <= i) L[oi + col[k]] = stiff[k];
    for (let j = first[i]; j <= i; j++) {
      const oj = at[j] - first[j];
      let s = L[oi + j];
      for (let k = Math.max(first[i], first[j]); k < j; k++) s -= L[oi + k] * L[oj + k];
      if (j < i) L[oi + j] = s / L[oj + j];
      else { if (!(s > 0)) throw new Error('The solver lost its footing on this outline.'); L[oi + i] = Math.sqrt(s); }
    }
  }
  return (b) => {
    const x = Float64Array.from(b);
    for (let i = 0; i < n; i++) { const o = at[i] - first[i]; let s = x[i]; for (let k = first[i]; k < i; k++) s -= L[o + k] * x[k]; x[i] = s / L[o + i]; }
    for (let i = n - 1; i >= 0; i--) { const o = at[i] - first[i], s = (x[i] /= L[o + i]); for (let k = first[i]; k < i; k++) x[k] -= L[o + k] * s; }
    return x;
  };
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const addTo = (a, k, b) => { for (let i = 0; i < a.length; i++) a[i] += k * b[i]; };

function jacobi(A) { // all eigenpairs of a small symmetric matrix; rows of V are the vectors
  const n = A.length, V = A.map((_, i) => Float64Array.from({ length: n }, (_, j) => +(i === j)));
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      off = Math.max(off, Math.abs(A[p][q]) / Math.sqrt(Math.abs(A[p][p] * A[q][q]) + 1e-300));
      if (Math.abs(A[p][q]) < 1e-18) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.hypot(th, 1)), c = 1 / Math.hypot(t, 1), s = t * c;
      for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; }
      const [P, Q, vp, vq] = [A[p], A[q], V[p], V[q]];
      for (let k = 0; k < n; k++) { let x = P[k], y = Q[k]; P[k] = c * x - s * y; Q[k] = s * x + c * y; x = vp[k]; y = vq[k]; vp[k] = c * x - s * y; vq[k] = s * x + c * y; }
    }
    if (off < 1e-11) break;
  }
  return A.map((r, i) => ({ value: r[i], vector: V[i] })).sort((a, b) => b.value - a.value);
}

function lowest(sys, count) {
  const { n, mass } = sys, solve = factor(sys), want = Math.min(n, Math.ceil(count * 2.65) + 16), V = [], MV = [], T = [];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const accept = (w) => { // make w independent of everything so far, twice for safety
    for (let twice = 0; twice < 2; twice++) for (let i = 0; i < V.length; i++) addTo(w, -dot(w, MV[i]), V[i]);
    const m = times(sys, mass, w), size = Math.sqrt(dot(w, m));
    if (size < 1e-14) return;
    V.push(w.map((x) => x / size)); MV.push(m.map((x) => x / size));
  };
  for (let i = 0; i < BLOCK; i++) accept(Float64Array.from({ length: n }, random));
  for (let j = 0; j < V.length; j++) {
    const w = solve(MV[j]);
    T.push(Float64Array.from({ length: j + 1 }, (_, i) => dot(w, MV[i])));
    if (V.length < want) accept(w);
  }
  const m = V.length, full = Array.from({ length: m }, (_, i) => Float64Array.from({ length: m }, (_, j) => T[Math.max(i, j)][Math.min(i, j)]));
  return jacobi(full).slice(0, count).map(({ value, vector }) => { const x = new Float64Array(n); vector.forEach((c, i) => addTo(x, c, V[i])); return { lambda: 1 / value, x }; });
}

// outline: area 1. Returns squared wave numbers, unit-energy mode shapes at every node, and the triangles to draw.
export function solveDrum(outline, { count = MODES, h = H } = {}) {
  const { nodes, six, fixed } = quadratic(makeMesh(outline, h)), sys = assemble(nodes, six, fixed), found = lowest(sys, count);
  const n = nodes.length, modes = new Float32Array(n * found.length);
  let residual = 0;
  found.forEach(({ lambda, x }, m) => {
    const Kx = times(sys, sys.stiff, x), size = Math.sqrt(dot(Kx, Kx)); addTo(Kx, -lambda, times(sys, sys.mass, x));
    residual = Math.max(residual, Math.sqrt(dot(Kx, Kx)) / size);
    const sign = Math.sign(x.reduce((s, v) => s + v ** 3, 0)) || 1;
    x.forEach((v, i) => { modes[m * n + sys.where[i]] = sign * v; });
  });
  return { lambda: Float64Array.from(found, (f) => f.lambda), modes, nodes: Float32Array.from(nodes.flat()), six: Uint32Array.from(six.flat()), residual };
}

// Which triangle holds (x, y), and how much of each of its six nodes to take there.
export function locate({ nodes, six }, x, y) {
  for (let t = 0; t < six.length; t += 6) {
    const [a, b, c] = [six[t] * 2, six[t + 1] * 2, six[t + 2] * 2];
    const ax = nodes[a], ay = nodes[a + 1], A = (nodes[b] - ax) * (nodes[c + 1] - ay) - (nodes[b + 1] - ay) * (nodes[c] - ax);
    const v = ((x - ax) * (nodes[c + 1] - ay) - (y - ay) * (nodes[c] - ax)) / A, w = ((nodes[b] - ax) * (y - ay) - (nodes[b + 1] - ay) * (x - ax)) / A, u = 1 - v - w;
    if (u >= -1e-5 && v >= -1e-5 && w >= -1e-5) return { at: Array.from(six.subarray(t, t + 6)), weight: [u * (2 * u - 1), v * (2 * v - 1), w * (2 * w - 1), 4 * u * v, 4 * v * w, 4 * w * u] };
  }
  return null;
}
export function modesAt(drum, x, y) {
  const spot = locate(drum, x, y), n = drum.nodes.length / 2;
  return spot && Float64Array.from(drum.lambda, (_, m) => spot.at.reduce((s, i, k) => s + spot.weight[k] * drum.modes[m * n + i], 0));
}
