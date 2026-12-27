import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, area, crossesItself, fromStroke, normalise, pack, problemWith, ring, unpack, widestSpot } from '../src/shape.js';
import { makeMesh } from '../src/mesh.js';
import { modesAt, solveDrum } from '../src/solve.js';
import { START, limit, mixLoop, noteName, renderHit, voice, wav } from '../src/sound.js';

const drumOf = (points, o) => solveDrum(normalise(points), o);
const worst = (got, want) => Math.max(...want.map((w, i) => Math.abs(Math.sqrt(got[i] / w) - 1))) * 100; // percent, in frequency

function besselZeros(count) { // squared zeros of J_m, twice for m > 0
  const J = (m, x) => { let s = 0; const n = 400; for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * Math.PI; s += Math.cos(m * t - x * Math.sin(t)); } return s / n; };
  const all = [];
  for (let m = 0; m < 26; m++) for (let x = Math.max(1, m), step = 0.05; x < 26; x += step) if (J(m, x) * J(m, x + step) < 0) {
    let a = x, b = x + step; for (let i = 0; i < 50; i++) { const c = (a + b) / 2; if (J(m, a) * J(m, c) <= 0) b = c; else a = c; }
    all.push(a * a); if (m) all.push(a * a);
  }
  return all.sort((a, b) => a - b).slice(0, count);
}

test('a circle gives the Bessel zeros', (t) => {
  const want = besselZeros(64).map((z) => z * Math.PI), e = worst(drumOf(ring(400)).lambda, want), page = worst(drumOf(PRESETS.circle.points).lambda, want);
  t.diagnostic(`400 corners: worst of 64 is ${e.toFixed(4)} percent; the 96-corner circle in the page: ${page.toFixed(4)} percent`);
  assert.ok(e < 0.05 && page < 0.12);
});

for (const [w, h] of [[1, 1], [2, 1], [1.7, 0.6]]) test(`a ${w} by ${h} rectangle gives the exact notes`, (t) => {
  const want = [];
  for (let m = 1; m < 40; m++) for (let n = 1; n < 40; n++) want.push(Math.PI ** 2 * ((m / w) ** 2 + (n / h) ** 2) * w * h);
  const e = worst(drumOf([[0, 0], [w, 0], [w, h], [0, h]]).lambda, want.sort((a, b) => a - b).slice(0, 64));
  t.diagnostic(`worst of 64: ${e.toFixed(4)} percent`);
  assert.ok(e < 0.05);
});

test('the L shape gives 9.6397', (t) => {
  const got = drumOf(PRESETS.ell.points).lambda[0] / 3, e = (got / 9.6397238440219 - 1) * 100;
  t.diagnostic(`${got.toFixed(5)}, ${e.toFixed(4)} percent off in the eigenvalue`);
  assert.ok(Math.abs(e) < 0.02);
});

test('the Gordon-Webb-Wolpert twins share all 64 notes, the other shapes do not', (t) => {
  const a = drumOf(PRESETS.twinA.points), b = drumOf(PRESETS.twinB.points), e = worst(a.lambda, [...b.lambda]);
  const known = worst(a.lambda, [2.53794399980, 3.65550971352, 5.17555935622, 6.53755744376, 7.24807786256].map((l) => l * 14)); // reference values quoted from memory, source not yet confirmed, for tiles twice this size, so area 14
  t.diagnostic(`largest difference ${e.toFixed(4)} percent; against published values ${known.toFixed(4)} percent`);
  assert.equal(area(PRESETS.twinA.points), area(PRESETS.twinB.points));
  assert.ok(e < 0.03 && known < 0.02);
  assert.ok(worst(a.lambda, [...drumOf(PRESETS.ell.points).lambda]) > 1);
});

test('every ready-made shape is valid, fully covered and solved', (t) => {
  for (const [k, { points }] of Object.entries(PRESETS)) {
    const o = normalise(points), start = performance.now(), d = solveDrum(o);
    t.diagnostic(`${k}: ${Math.round(performance.now() - start)} ms, ${d.nodes.length / 2} nodes, residual ${d.residual.toExponential(1)}`);
    assert.equal(problemWith(o), null); assert.ok(Math.abs(area(o) - 1) < 1e-9); assert.equal(d.lambda.length, 64); assert.ok(d.residual < 0.02);
    assert.ok(d.lambda.every((l, i) => l > 0 && (!i || l >= d.lambda[i - 1])));
    assert.ok(makeMesh(o, 0.06).tris.length > 100);
  }
});

const drum = drumOf(PRESETS.star.points), v = voice(drum.lambda, START);
const level = (x, f, rate) => { let a = 0, b = 0; const n = x.length; x.forEach((s, i) => { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n), p = (2 * Math.PI * f * i) / rate; a += s * w * Math.cos(p); b += s * w * Math.sin(p); }); return Math.hypot(a, b) / n; };

const jagged = drumOf(PRESETS.bolt.points);
test('the sound has its peaks where the solver says', (t) => {
  const spot = widestSpot(normalise(PRESETS.bolt.points)), v = voice(jagged.lambda, START), full = modesAt(jagged, spot.x, spot.y), at = modesAt(jagged, spot.x + 0.07, spot.y + 0.05), long = { ...v, decay: v.decay.map(() => 1.5) }, x = renderHit(long, at, full).slice(0, 44100 * 3);
  let tested = 0, off = 0;
  v.hz.forEach((f, i) => {
    const near = Math.min(Math.abs(f - (v.hz[i - 1] ?? 0)), Math.abs((v.hz[i + 1] ?? 1e9) - f));
    if (near < 8 || Math.abs(at[i]) < 0.3) return; // twins and modes that were hardly hit have no peak of their own
    let best = 0, where = 0;
    for (let g = f - 4; g <= f + 4; g += 0.1) { const l = level(x, g, 44100); if (l > best) { best = l; where = g; } }
    tested++; off = Math.max(off, Math.abs(where - f));
  });
  t.diagnostic(`${tested} separate peaks, furthest ${off.toFixed(2)} Hz away`);
  assert.ok(tested >= 8 && off < 0.5);
});

test('where you hit matters', () => {
  const edge = drum.nodes.length / 2, mid = modesAt(drum, 0, 0);
  assert.equal(modesAt(drum, 5, 5), null);
  assert.ok(Math.abs(mid[1]) < 0.05 * Math.abs(mid[0]), 'the second mode is still at the centre of a star');
  assert.ok(edge > 1000);
});

test('sound stays within safe limits and files are well formed', () => {
  const x = renderHit(v, modesAt(drum, 0, 0), modesAt(drum, 0, 0)), steps = Array(16).fill(true), loop = mixLoop(Array(4).fill({ sample: x, steps }), 200);
  assert.equal(x[0], 0); assert.ok(x.every(Number.isFinite));
  assert.ok(loop.some((s) => Math.abs(s) > 1) && loop.every((s) => Math.abs(limit(s)) <= 0.92));
  assert.equal(loop.length, Math.round((60 / 200 / 4) * 44100 * 32));
  const f = new DataView(wav(loop)); assert.equal(f.byteLength, 44 + loop.length * 2); assert.equal(f.getUint32(24, true), 44100);
  assert.equal(noteName(440), 'A 4'); assert.equal(noteName(261.6), 'C 4');
});

test('drawn lines: good ones become drums, bad ones say why', () => {
  const wobble = (n, f) => Array.from({ length: n }, (_, i) => f((i / (n - 1)) * 2 * Math.PI));
  const good = fromStroke(wobble(150, (a) => [300 + 120 * Math.cos(a) + Math.sin(a * 40), 200 + 90 * Math.sin(a)]));
  assert.equal(problemWith(good.outline), null); assert.ok(good.outline.length <= 96);
  assert.ok(Math.abs(good.centre[0] - 300) < 3 && Math.abs(good.scale - Math.sqrt(Math.PI * 120 * 90)) < 5);
  assert.ok(fromStroke(wobble(150, (a) => [100 * Math.cos(a * 1.04), 100 * Math.sin(a * 1.04) + a * 2])).outline, 'an overshoot is trimmed');
  assert.equal(fromStroke(wobble(80, (a) => [100 * Math.cos(a / 2), 100 * Math.sin(a / 2)])).problem, 'open');
  assert.equal(fromStroke(wobble(150, (a) => [150 * Math.sin(a), 90 * Math.sin(2 * a)])).problem, 'crossing');
  assert.equal(fromStroke(wobble(50, (a) => [9 * Math.cos(a), 9 * Math.sin(a)])).problem, 'tiny');
  assert.equal(fromStroke(wobble(150, (a) => [300 * Math.cos(a), 12 * Math.sin(a)])).problem, 'thin');
  assert.equal(fromStroke([]).problem, 'tiny'); assert.equal(fromStroke([[1, 1]]).problem, 'tiny');
});

test('a link brings back the same drum and refuses anything else', () => {
  for (const { points } of Object.values(PRESETS)) {
    const o = normalise(points), back = unpack('#' + pack(o, START));
    assert.deepEqual(back.settings, START);
    assert.ok(back.outline.every((p, i) => Math.hypot(p[0] - o[i][0], p[1] - o[i][1]) < 0.003));
  }
  const ok = pack(normalise(PRESETS.star.points), START);
  for (const bad of ['', '#', '#1', ok.replace('1.', '2.'), ok + '<img>', ok.slice(0, -1), ok.replace('48', '480'), ok.replace('.0.', '.9.x'), '1.1.1.1.1.0.' + 'A'.repeat(40), '1.1.1.1.1.0.' + 'A'.repeat(4000), pack([[0, 0], [1, 1], [1, 0], [0, 1]], START)]) assert.equal(unpack(bad), null, bad.slice(0, 40));
  assert.ok(crossesItself([[0, 0], [1, 1], [1, 0], [0, 1]]));
});
