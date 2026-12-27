// The drum you see: skin, shell, hoop, sand and camera. World: outline (x, y) lies at (x, height, -y).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { inside, widestSpot } from './shape.js';

const DEEP = 0.34, SWAY = 0.5; // shell depth; slow-motion speed of the lowest tone, in swings per second
const CELLS = 150, GRAINS = 7000;
const LOOKS = [
  { color: '#e9ddd4', rough: 0.36, metal: 0, ink: '#8e1509', sand: '#33060a' },
  { color: '#dcb98c', rough: 0.7, metal: 0, ink: '#7c2208', sand: '#33060a' },
  { color: '#40262a', rough: 0.55, metal: 0, ink: '#ffb9a8', sand: '#ffe9e0' },
  { color: '#c9d0d6', rough: 0.24, metal: 0.9, ink: '#5f0d08', sand: '#33060a' },
];
const ease = (t) => 1 - (1 - t) ** 3;

function offset(outline, d) { // move every side outwards by d
  const n = outline.length;
  return outline.map((b, i) => {
    const a = outline[(i + n - 1) % n], c = outline[(i + 1) % n], u = Math.atan2(b[1] - a[1], b[0] - a[0]), v = Math.atan2(c[1] - b[1], c[0] - b[0]);
    const half = Math.atan2(Math.sin(v - u), Math.cos(v - u)) / 2, m = u + half - Math.PI / 2, r = d / Math.max(0.45, Math.cos(half));
    return [b[0] + r * Math.cos(m), b[1] + r * Math.sin(m)];
  });
}
function band(outer, inner, y0, y1, crease = 0.6) { // a closed ring with a flat top
  const v = [], quad = (a, b, c, d) => v.push(...a, ...b, ...c, ...a, ...c, ...d), at = (p, y) => [p[0], y, -p[1]];
  outer.forEach((p, i) => {
    const j = (i + 1) % outer.length, q = outer[j];
    quad(at(p, y0), at(q, y0), at(q, y1), at(p, y1));
    if (inner) { quad(at(p, y1), at(q, y1), at(inner[j], y1), at(inner[i], y1)); quad(at(inner[i], y1), at(inner[j], y1), at(inner[j], y0), at(inner[i], y0)); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return toCreasedNormals(g, crease);
}

export function makeView(canvas, stage, still) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30), drumGroup = new THREE.Group();
  const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.42; pmrem.dispose();
  const sun = new THREE.DirectionalLight('#fff4ea', 1.9); sun.position.set(-1.8, 3, 1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -2.4, right: 2.4, top: 2.4, bottom: -2.4, near: 0.5, far: 8 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#3a0508', opacity: 0.5 })); floor.receiveShadow = true;
  scene.add(sun, floor, drumGroup);

  // Contour lines are drawn from the real height of the skin, so a flat skin is blank and a moving one is a map of itself.
  const lines = { ink: { value: new THREE.Color() }, gap: { value: 0.0135 } };
  const skinMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  skinMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, lines);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = position.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUp; uniform vec3 ink; uniform float gap;').replace('#include <color_fragment>', `#include <color_fragment>
      float level = vUp / gap, wide = fwidth(level), near = abs(fract(level) - 0.5);
      float line = (1.0 - smoothstep(0.5, 1.5, near / max(wide, 1e-5))) * (1.0 - smoothstep(0.25, 0.6, wide));
      diffuseColor.rgb = mix(diffuseColor.rgb, ink, clamp(-vUp * 6.5, 0.0, 0.7));
      diffuseColor.rgb = mix(diffuseColor.rgb, ink, line * 0.85);`);
  };
  const shellMat = new THREE.MeshPhysicalMaterial({ color: '#b5200f', roughness: 0.4, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
  shellMat.onBeforeCompile = (s) => { // lacquer with flakes in it, like an old sparkle kit
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <color_fragment>', `#include <color_fragment>
      vec3 c = floor(vAt * 210.0); float r = fract(sin(dot(c, vec3(12.99, 78.23, 37.72))) * 43758.5453);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.72, 0.6), step(0.93, r) * 0.55) * (0.85 + 0.3 * fract(r * 7.0));`);
  };
  const metal = new THREE.MeshStandardMaterial({ color: '#fffaf5', metalness: 0.55, roughness: 0.22, side: THREE.DoubleSide, envMapIntensity: 1.7 });
  const sandGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(GRAINS * 3), 3));
  const sandMat = new THREE.PointsMaterial({ size: 0.011 }), sand = new THREE.Points(sandGeo, sandMat); sand.frustumCulled = false; sand.visible = false;
  const stick = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.005, 8, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#33060a' })); stick.visible = false;
  drumGroup.add(sand, stick);

  let outline = null, parts = [], skin = null, drum = null, flat = null, grid = null, box = null, look = LOOKS[0];
  let swing = null, pure = -1, top = false, drawing = false, yaw = -0.32, tilt = 0.86, last = 0, frame = 0, wake = 0, grow = null, cam = null, heights = null;
  const grains = new Float32Array(GRAINS * 3);

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); cam = null; poke();
  }
  function wanted() {
    const t = drawing || top ? Math.PI / 2 - 1e-4 : tilt, y = drawing || top ? 0 : yaw, tall = Math.tan((camera.fov * Math.PI) / 360), wide = tall * camera.aspect;
    if (drawing || !outline) return { t, y, d: 1.25 / tall / Math.min(1, camera.aspect) };
    let d = 0; // the nearest distance at which every point of the hoop and the base is in the picture
    for (const [px, py] of outline) for (const up of [0.03, -DEEP]) {
      const z = -py, h = up + 0.13 * Math.cos(t), side = Math.abs(px * Math.cos(y) - z * Math.sin(y)), out = px * Math.sin(y) + z * Math.cos(y);
      d = Math.max(d, out * Math.cos(t) + h * Math.sin(t) + Math.max((side + 0.06) / wide, (Math.abs(h * Math.cos(t) - out * Math.sin(t)) + 0.06) / tall) / 0.97);
    }
    return { t, y, d };
  }
  function aim(dt) {
    const w = wanted();
    if (!cam || still()) cam = w;
    else { const k = 1 - Math.exp(-dt * 5); cam = { t: cam.t + (w.t - cam.t) * k, y: cam.y + (w.y - cam.y) * k, d: cam.d + (w.d - cam.d) * k }; }
    const low = -0.13 * Math.cos(cam.t);
    camera.position.set(cam.d * Math.cos(cam.t) * Math.sin(cam.y), cam.d * Math.sin(cam.t) + low, cam.d * Math.cos(cam.t) * Math.cos(cam.y)); camera.lookAt(0, low, 0);
    return Math.abs(cam.t - w.t) + Math.abs(cam.y - w.y) + Math.abs(cam.d - w.d) > 0.002;
  }

  function setOutline(next, from) {
    parts.forEach((m) => { drumGroup.remove(m); m.geometry.dispose(); }); outline = next; drum = null; swing = null; pure = -1; stick.visible = false;
    const mesh = (g, m, shade = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shade; o.receiveShadow = true; drumGroup.add(o); return o; };
    const shape = new THREE.Shape(next.map((p) => new THREE.Vector2(...p)));
    skin = mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), skinMat, false);
    parts = [skin, mesh(band(offset(next, 0.012), null, -DEEP, 0.004), shellMat), mesh(band(offset(next, 0.034), offset(next, -0.006), -0.05, 0.026), metal), mesh(band(offset(next, 0.026), offset(next, 0.01), -DEEP, -DEEP + 0.035), metal), ...lugs(next, mesh)];
    floor.position.y = -DEEP; box = null;
    scatter(); setLook(LOOKS.indexOf(look));
    const g = from ?? { x: 0, y: 0, s: 0.94 };
    grow = still() ? null : { ...g, t: 0 }; place(still() ? 1 : 0); poke();
  }
  function place(k) { // the drum rises out of the line that was drawn
    const g = grow ?? { x: 0, y: 0, s: 1 }, s = g.s + (1 - g.s) * k;
    drumGroup.position.set(g.x * (1 - k), -DEEP * (1 - k), -g.y * (1 - k)); drumGroup.scale.set(s, Math.max(0.02, k), s);
    drumGroup.position.y = -DEEP + DEEP * Math.max(0.02, k);
  }
  function lugs(p, mesh) {
    const spots = [], lens = p.map((a, i) => { const b = p[(i + 1) % p.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); }), total = lens.reduce((a, b) => a + b), count = Math.max(6, Math.round(total / 0.42));
    for (let k = 0; k < count; k++) {
      let s = ((k + 0.5) / count) * total, i = 0;
      while (i < p.length - 1 && s > lens[i]) s -= lens[i++];
      const a = p[i], b = p[(i + 1) % p.length], dx = (b[0] - a[0]) / lens[i], dy = (b[1] - a[1]) / lens[i], t = lens[i] > 0.16 ? Math.min(lens[i] - 0.06, Math.max(0.06, s)) : s;
      const x = a[0] + dx * t + dy * 0.03, y = a[1] + dy * t - dx * 0.03;
      if (!inside(p, x, y)) spots.push([x, y, Math.atan2(dy, dx)]);
    }
    const make = (g, y) => { const m = mesh(g, metal), im = new THREE.InstancedMesh(g, metal, spots.length), o = new THREE.Object3D(); drumGroup.remove(m); spots.forEach(([x, z, a], i) => { o.position.set(x, y, -z); o.rotation.y = a; o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.castShadow = true; drumGroup.add(im); return im; };
    return [make(new THREE.CapsuleGeometry(0.017, 0.055, 4, 10), -DEEP * 0.56), make(new THREE.CylinderGeometry(0.0055, 0.0055, DEEP * 0.5, 6), -DEEP * 0.3)];
  }

  function setDrum(d) {
    drum = d;
    const n = d.nodes.length / 2, pos = new Float32Array(n * 3), index = [], s = d.six;
    for (let i = 0; i < n; i++) { pos[i * 3] = d.nodes[i * 2]; pos[i * 3 + 2] = -d.nodes[i * 2 + 1]; }
    for (let t = 0; t < s.length; t += 6) index.push(s[t], s[t + 3], s[t + 5], s[t + 3], s[t + 1], s[t + 4], s[t + 5], s[t + 4], s[t + 2], s[t + 3], s[t + 4], s[t + 5]);
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
    skin.geometry.dispose(); skin.geometry = g; skin.frustumCulled = false; heights = new Float32Array(n);
    const m = d.lambda.length, base = Math.sqrt(d.lambda[0]);
    swing = { re: new Float64Array(m), im: new Float64Array(m), speed: Float64Array.from(d.lambda, (l) => (2 * Math.PI * SWAY * Math.sqrt(l)) / base), fade: new Float64Array(m).fill(1) };
    flat = new Float32Array(n); buildGrid(d); poke();
  }
  function buildGrid({ nodes, six }) { // for each little square: its triangle and weights, so sand can look up the motion under it
    const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), step = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) / (CELLS - 1);
    const at = new Int32Array(CELLS * CELLS * 6).fill(-1), weight = new Float32Array(CELLS * CELLS * 6);
    for (let t = 0; t < six.length; t += 6) {
      const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap((k) => [nodes[six[t + k] * 2], nodes[six[t + k] * 2 + 1]]), A = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), lo = (v, o) => Math.max(0, Math.ceil((v - o) / step)), hi = (v, o) => Math.min(CELLS - 1, Math.floor((v - o) / step));
      for (let j = lo(Math.min(ay, by, cy), y0); j <= hi(Math.max(ay, by, cy), y0); j++) for (let i = lo(Math.min(ax, bx, cx), x0); i <= hi(Math.max(ax, bx, cx), x0); i++) {
        const x = x0 + i * step, y = y0 + j * step, v = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / A, w = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / A, u = 1 - v - w;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        const k = (j * CELLS + i) * 6; at.set(six.subarray(t, t + 6), k); weight.set([u * (2 * u - 1), v * (2 * v - 1), w * (2 * w - 1), 4 * u * v, 4 * v * w, 4 * w * u], k);
      }
    }
    grid = { x0, y0, step, at, weight, shake: new Float32Array(CELLS * CELLS) };
  }
  const cellOf = (x, y, r = 0.5, q = 0.5) => { const i = Math.floor((x - grid.x0) / grid.step + r), j = Math.floor((y - grid.y0) / grid.step + q); return i < 0 || j < 0 || i >= CELLS || j >= CELLS ? -1 : j * CELLS + i; };
  const lookUp = (field, c) => { let s = 0; for (let k = c * 6; k < c * 6 + 6; k++) s += grid.weight[k] * field[grid.at[k]]; return s; };

  function measureShake() { // how hard each spot shakes, all tones together
    const n = flat.length, m = swing.re.length; flat.fill(0);
    for (let i = 0; i < m; i++) { const e = swing.re[i] ** 2 + swing.im[i] ** 2; if (e < 1e-9) continue; for (let k = 0, o = i * n; k < n; k++) flat[k] += e * drum.modes[o + k] ** 2; }
    for (let k = 0; k < n; k++) flat[k] = Math.sqrt(flat[k]);
    for (let c = 0; c < CELLS * CELLS; c++) grid.shake[c] = grid.at[c * 6] < 0 ? -1 : Math.max(0, lookUp(flat, c));
  }
  function moveSand(times = 1) {
    const { shake, step } = grid;
    for (let round = 0; round < times; round++) for (let i = 0; i < GRAINS; i++) {
      const x = grains[i * 3], y = grains[i * 3 + 1], c = cellOf(x, y, Math.random(), Math.random()), a = c < 0 ? -1 : shake[c]; // a random corner of the square, which averages out to a smooth field
      grains[i * 3 + 2] = 0;
      if (a < 0.0035) continue;
      const side = (d) => (shake[c + d] >= 0 ? shake[c + d] : a), hop = Math.min(a, 0.07);
      const nx = x + (Math.random() - 0.5) * hop * 0.42 - (side(1) - side(-1)) * 0.11, ny = y + (Math.random() - 0.5) * hop * 0.42 - (side(CELLS) - side(-CELLS)) * 0.11, to = cellOf(nx, ny);
      if (to >= 0 && shake[to] >= 0) { grains[i * 3] = nx; grains[i * 3 + 1] = ny; }
      grains[i * 3 + 2] = Math.random() ** 2 * hop * 0.9;
    }
  }
  function drawSand() {
    const p = sandGeo.attributes.position.array;
    for (let i = 0; i < GRAINS; i++) {
      const x = grains[i * 3], y = grains[i * 3 + 1], c = grid ? cellOf(x, y) : -1;
      p[i * 3] = x; p[i * 3 + 2] = -y; p[i * 3 + 1] = 0.006 + grains[i * 3 + 2] + (c >= 0 && grid.at[c * 6] >= 0 ? lookUp(heights, c) : 0);
    }
    sandGeo.attributes.position.needsUpdate = true;
  }
  function scatter() {
    if (!outline) return;
    const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    for (let i = 0; i < GRAINS; i++) { let x, y; do { x = x0 + Math.random() * w; y = y0 + Math.random() * h; } while (!inside(outline, x, y)); grains.set([x, y, 0], i * 3); }
  }

  function shapeSkin() {
    const n = heights.length, p = skin.geometry.attributes.position; heights.fill(0);
    for (let i = 0; i < swing.im.length; i++) { const a = swing.im[i]; if (Math.abs(a) < 1e-6) continue; const m = drum.modes; for (let k = 0, o = i * n; k < n; k++) heights[k] += a * m[o + k]; }
    for (let k = 0; k < n; k++) p.array[k * 3 + 1] = heights[k];
    lines.gap.value += (Math.max(0.0045, Math.min(0.016, heights.reduce((m, h) => Math.max(m, Math.abs(h)), 0) / 8)) - lines.gap.value) * 0.08; // finer lines as the motion dies away
    p.needsUpdate = true; skin.geometry.computeVertexNormals();
  }
  const energy = () => { let e = 0; if (swing) for (let i = 0; i < swing.re.length; i++) e = Math.max(e, Math.hypot(swing.re[i], swing.im[i])); return e; };

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; frame++;
    let busy = aim(dt);
    if (grow) { grow.t = Math.min(1, grow.t + dt / 0.8); place(ease(grow.t)); if (grow.t === 1) grow = null; busy = true; }
    if (swing) {
      const e = energy();
      if (e > 4e-4) {
        busy = !still() || busy;
        if (!still()) for (let i = 0; i < swing.re.length; i++) {
          const t = swing.speed[i] * dt, r = i === pure ? 1 : Math.exp(-swing.fade[i] * dt), c = Math.cos(t) * r, s = Math.sin(t) * r, x = swing.re[i], y = swing.im[i];
          swing.re[i] = x * c - y * s; swing.im[i] = x * s + y * c;
        }
      } else if (e) { swing.re.fill(0); swing.im.fill(0); }
      shapeSkin();
      if (sand.visible) { if (!still() && (e || frame % 9 === 0)) { if (frame % 3 === 0) measureShake(); moveSand(); } drawSand(); }
    }
    api.onFrame?.(swing);
    renderer.render(scene, camera);
    wake = busy ? requestAnimationFrame(tick) : 0;
  }
  function poke() { if (!wake) { last = performance.now(); wake = requestAnimationFrame(tick); } }
  function settle() { if (still() && swing && sand.visible) { measureShake(); moveSand(260); } }
  function setLook(i) { look = LOOKS[i] ?? LOOKS[0]; skinMat.color.set(look.color); skinMat.roughness = look.rough; skinMat.metalness = look.metal; lines.ink.value.set(look.ink); sandMat.color.set(look.sand); stick.material.color.set(look.sand); poke(); }

  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitAt = new THREE.Vector3();
  const api = {
    setOutline, setDrum, setLook, resize, poke,
    onFrame: null,
    spotAt(px, py) { ray.setFromCamera(new THREE.Vector2((px / stage.clientWidth) * 2 - 1, 1 - (py / stage.clientHeight) * 2), camera); return ray.ray.intersectPlane(plane, hitAt) && outline && inside(outline, hitAt.x, -hitAt.z) ? [hitAt.x, -hitAt.z] : null; },
    screenOf(x, y) { const v = new THREE.Vector3(x, 0, -y).project(camera); return [((v.x + 1) / 2) * stage.clientWidth, ((1 - v.y) / 2) * stage.clientHeight]; },
    worldPerPixel: () => (2 * 1.25) / Math.min(stage.clientWidth, stage.clientHeight),
    strike(kick, fade) { // kick: size of each tone's push, as a height
      if (!swing) return;
      if (pure >= 0 || still()) { swing.re.fill(0); swing.im.fill(0); }
      pure = -1; swing.fade.set(fade); kick.forEach((a, i) => { swing[still() ? 'im' : 're'][i] += a; }); settle(); poke();
    },
    hold(i) { if (!swing) return; pure = i; swing.re.fill(0); swing.im.fill(0); if (i >= 0) { const n = drum.nodes.length / 2; let m = 0; for (let k = 0; k < n; k++) m = Math.max(m, Math.abs(drum.modes[i * n + k])); swing.im[i] = 0.12 / m / Math.max(1, (drum.lambda[i] / drum.lambda[0]) ** 0.22); } settle(); poke(); },
    sand(on) { sand.visible = on; if (on) { scatter(); settle(); } poke(); },
    fromAbove(on) { top = on; poke(); },
    draw(on) { drawing = on; drumGroup.visible = !on; floor.visible = !on; if (on) cam = null; poke(); },
    turn(dx, dy) { yaw += dx * 0.008; tilt = Math.max(0.35, Math.min(1.45, tilt + dy * 0.006)); poke(); },
    showStick(spot) { stick.visible = Boolean(spot); if (spot) stick.position.set(spot[0], 0.03, -spot[1]); poke(); },
    middle: () => { box ??= widestSpot(outline); return [box.x, box.y]; },
  };
  new ResizeObserver(resize).observe(stage); resize(); setLook(0);
  return api;
}
