// Fills an outline with triangles: about h wide in general, much finer near inward corners, where skins bend sharply.
import Delaunator from 'delaunator';
import { area, edgeDistance, inside } from './shape.js';

const FINEST = 0.06; // triangle size at a sharp inward corner, as a share of h
const GROWTH = 0.3; // how fast triangles may grow with distance from it

function sizeField(outline, h) {
  const n = outline.length, corners = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [outline[(i + n - 1) % n], outline[i], outline[(i + 1) % n]];
    let turn = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (turn < -0.35) corners.push([b[0], b[1], h * Math.max(FINEST, 1 + turn * 0.62)]);
  }
  return (x, y) => corners.reduce((s, [cx, cy, least]) => Math.min(s, least + GROWTH * Math.hypot(x - cx, y - cy)), h);
}

function splitEdges(outline, size) {
  const out = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), grid = 64, sum = [0];
    for (let k = 0; k < grid; k++) { const t = (k + 0.5) / grid; sum.push(sum[k] + len / grid / size(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))); }
    const pieces = Math.max(1, Math.ceil(sum[grid]));
    for (let p = 0, k = 0; p < pieces; p++) {
      const want = (sum[grid] * p) / pieces;
      while (k < grid - 1 && sum[k + 1] < want) k++;
      const t = p ? (k + (want - sum[k]) / (sum[k + 1] - sum[k])) / grid : 0;
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  });
  return out;
}

function fillInside(outline, size, h) {
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]), pts = [], cells = new Map(), g = h * FINEST * 2;
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const key = (i, j) => i * 100003 + j;
  const crowded = (x, y, r) => {
    const m = Math.ceil(r / g), ci = Math.floor(x / g), cj = Math.floor(y / g);
    for (let i = ci - m; i <= ci + m; i++) for (let j = cj - m; j <= cj + m; j++) for (const q of cells.get(key(i, j)) ?? []) if (Math.hypot(q[0] - x, q[1] - y) < r) return true;
    return false;
  };
  for (let level = 0; h / 2 ** level > h * FINEST * 0.6; level++) {
    const d = h / 2 ** level;
    for (let row = 0, y = y0; y <= y1; y += d * 0.866, row++) for (let x = x0 + (row % 2) * d * 0.5; x <= x1; x += d) {
      const s = size(x, y);
      if (s > d * 1.0001 || s <= d / 2) continue;
      if (!inside(outline, x, y) || edgeDistance(outline, x, y) < 0.6 * s || (level && crowded(x, y, 0.72 * s))) continue;
      const k = key(Math.floor(x / g), Math.floor(y / g));
      cells.set(k, [...(cells.get(k) ?? []), [x, y]]); pts.push([x, y]);
    }
  }
  return pts;
}

export function makeMesh(outline, h) {
  const size = sizeField(outline, h);
  let edge = splitEdges(outline, size), free = fillInside(outline, size, h);
  const triangulate = () => Delaunator.from([...edge, ...free]).triangles;
  for (let pass = 0; pass < 6; pass++) { // even out the triangles
    const t = triangulate(), all = [...edge, ...free], sum = all.map(() => [0, 0, 0]);
    for (let e = 0; e < t.length; e++) {
      const a = t[e], b = t[e % 3 === 2 ? e - 2 : e + 1], add = (i, q) => { sum[i][0] += q[0]; sum[i][1] += q[1]; sum[i][2]++; };
      add(a, all[b]); add(b, all[a]);
    }
    free = free.map((p, i) => { const [x, y, n] = sum[i + edge.length], q = [(p[0] + x / n) / 2, (p[1] + y / n) / 2]; return inside(outline, ...q) && edgeDistance(outline, ...q) > 0.45 * size(...q) ? q : p; });
  }
  const target = Math.abs(area(outline));
  for (let tries = 0; tries < 40; tries++) {
    const t = triangulate(), n = edge.length, seen = new Set();
    for (let e = 0; e < t.length; e++) { const a = t[e], b = t[e % 3 === 2 ? e - 2 : e + 1]; if (a < n && b < n) seen.add(Math.min(a, b) * n + Math.max(a, b)); }
    const cut = new Set(edge.map((_, i) => i).filter((i) => { const j = (i + 1) % n; return !seen.has(Math.min(i, j) * n + Math.max(i, j)); }));
    if (cut.size) { // an edge of the outline is missing: halve it and clear the points that crowd it
      const mids = [...cut].map((i) => { const a = edge[i], b = edge[(i + 1) % n]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1]) / 2]; });
      free = free.filter((p) => mids.every((m) => Math.hypot(p[0] - m[0], p[1] - m[1]) > m[2]));
      edge = edge.flatMap((a, i) => { if (!cut.has(i)) return [a]; const b = edge[(i + 1) % n]; return [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]; });
      continue;
    }
    const pts = [...edge, ...free], tris = [];
    let covered = 0;
    for (let e = 0; e < t.length; e += 3) {
      const [a, b, c] = [pts[t[e]], pts[t[e + 1]], pts[t[e + 2]]], A = area([a, b, c]);
      if (Math.abs(A) < 1e-13 || !inside(outline, (a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)) continue;
      covered += Math.abs(A); tris.push(A > 0 ? [t[e], t[e + 1], t[e + 2]] : [t[e], t[e + 2], t[e + 1]]);
    }
    if (Math.abs(covered / target - 1) > 1e-6) break;
    return { pts, tris, edgeCount: edge.length };
  }
  throw new Error('This outline could not be filled with triangles.');
}
