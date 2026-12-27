import { PRESETS, PROBLEMS, fromStroke, inside, normalise, pack, unpack } from './shape.js';
import { modesAt } from './solve.js';
import { SKINS, START, STEPS, cmAcross, contact, limit, mixLoop, noteName, pull, renderHit, ringSeconds, stepSeconds, voice, wav } from './sound.js';
import { makeView } from './view.js';

const $ = (id) => document.getElementById(id), stage = $('stage'), RATE = 44100, KEYS = 'asdfghjk', KNOBS = ['size', 'tight', 'ring', 'stick'];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let view;
try { view = makeView($('scene'), stage, () => calm.matches); } catch (e) { $('say').textContent = 'This page needs 3D graphics, and this browser has them turned off.'; throw e; }
const PRESET_OUTLINES = Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [k, normalise(p.points)]));

// ---- the drum on the stage: replaced whole, never edited in place ----
let now = { outline: null, settings: START, drum: null, voice: null, full: null, spot: null, preset: null };
let waitingHit = null, tone = -1, lastPush = null;

const svg = (o) => { const r = Math.max(...o.flat().map(Math.abs)); return `<svg class="shape" viewBox="${-r * 1.08} ${-r * 1.08} ${r * 2.16} ${r * 2.16}" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M${o.map(([x, y]) => `${x.toFixed(3)} ${(-y).toFixed(3)}`).join('L')}Z"/></svg>`; };
let quiet = 0;
function say(text, keep = false) { $('say').textContent = text; clearTimeout(quiet); if (!keep && text) quiet = setTimeout(() => { $('say').textContent = ''; }, 6000); }

// ---- solving, off the main thread ----
const solved = new Map(), waiting = new Map(), keyOf = (o) => o.map((p) => p.map((v) => v.toFixed(4)).join()).join();
function helper() {
  const w = new Worker('solver.js');
  w.onmessage = ({ data }) => { const [ok, bad] = waiting.get(data.key); waiting.delete(data.key); if (data.error) { solved.delete(data.key); bad(new Error(data.error)); } else ok(data.drum); };
  w.onerror = () => say('The part that works out the sound could not start. Reload the page to try again.', true);
  return w;
}
const front = helper(), back = helper(); // the drum on the stage never waits for the ones in the beat
function solve(outline, worker = back) {
  const key = keyOf(outline);
  if (!solved.has(key)) {
    if (solved.size > 24) solved.delete(solved.keys().next().value);
    solved.set(key, new Promise((ok, bad) => { waiting.set(key, [ok, bad]); worker.postMessage({ key, outline }); }));
  }
  return solved.get(key);
}

// ---- sound ----
let audio = null, volume = null;
function wakeAudio() {
  if (!audio) {
    audio = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    volume = audio.createGain();
    const press = new DynamicsCompressorNode(audio, { threshold: -10, knee: 6, ratio: 8, attack: 0.002, release: 0.12 }), quarter = new GainNode(audio, { gain: 0.25 });
    const guard = new WaveShaperNode(audio, { curve: Float32Array.from({ length: 4097 }, (_, i) => limit((i / 2048 - 1) * 4)) }); // input is a quarter size, so peaks up to 4 still land on the curve
    volume.connect(press).connect(quarter).connect(guard).connect(audio.destination); setVolume();
  }
  if (audio.state !== 'running') audio.resume();
}
function setVolume() { const v = +$('loud').value; if (volume) volume.gain.setTargetAtTime((v / 100) ** 2 * 1.6, audio.currentTime, 0.02); }
function sound(sample, when = 0) {
  const b = audio.createBuffer(1, sample.length, RATE); b.copyToChannel(sample, 0);
  const s = new AudioBufferSourceNode(audio, { buffer: b }); s.connect(volume); s.start(when); return s;
}
let toneSource = null;
const hushTone = () => { toneSource?.stop(); toneSource = null; };

// ---- hitting ----
function hit(spot, { loud = true } = {}) {
  if (loud) wakeAudio();
  if (!now.drum) { waitingHit = { spot, loud }; return; }
  const at = modesAt(now.drum, ...spot);
  if (!at) return;
  now = { ...now, spot }; hushTone(); tone = -1;
  if (loud) sound(renderHit(now.voice, at, now.full));
  ripple(at); lastPush = at.map((a, i) => Math.abs(a * now.voice.push[i])); toneText();
}
function ripple(at) {
  const { lambda } = now.drum, s = Math.max(0.045, contact(now.settings[3]));
  const size = (v) => Array.from(v, (a, i) => (a * Math.exp((-lambda[i] * s * s) / 2)) / Math.sqrt(lambda[i])), top = size(now.full).reduce((t, a, i) => t + a * now.full[i], 0);
  const d = now.voice.decay, slower = 0.28 / Math.sqrt(d[0]); // the picture fades within seconds, faster for a short ring
  view.strike(size(at).map((a) => (a * 0.34) / top), d.map((x) => Math.min(9, x * slower)));
}

// ---- loading a drum onto the stage ----
async function load(outline, { settings = now.settings, preset = null, from, spot = null } = {}) {
  now = { outline, settings, drum: null, voice: null, full: null, spot, preset }; tone = -1; lastPush = null; hushTone();
  view.setOutline(outline, from); showKnobs(); toneText();
  for (const b of $('shapes').children) b.setAttribute('aria-pressed', String(b.dataset.k === preset));
  const late = setTimeout(() => say('Stretching the skin'), 350);
  try {
    const drum = await solve(outline, front);
    if (now.outline !== outline) return;
    const n = drum.nodes.length / 2; let best = 0;
    for (let i = 0; i < n; i++) if (Math.abs(drum.modes[i]) > Math.abs(drum.modes[best])) best = i;
    now = { ...now, drum, voice: voice(drum.lambda, now.settings), full: modesAt(drum, drum.nodes[best * 2], drum.nodes[best * 2 + 1]), best: [drum.nodes[best * 2], drum.nodes[best * 2 + 1]] };
    view.setDrum(drum); say(''); toneText();
    if (waitingHit) { const w = waitingHit; waitingHit = null; hit(inside(outline, ...w.spot) ? w.spot : now.best, w); }
    if (preset?.startsWith('twin')) compareTwins(preset);
  } catch (e) { if (now.outline === outline) say(`${e.message} Try drawing it again.`); } finally { clearTimeout(late); }
}
let twin = null;
async function compareTwins(preset) {
  const other = await solve(PRESET_OUTLINES[preset === 'twinA' ? 'twinB' : 'twinA']);
  if (now.preset !== preset || !now.drum) return;
  twin = { preset, lambda: other.lambda, gap: Math.max(...now.drum.lambda.map((l, i) => Math.abs(Math.sqrt(l / other.lambda[i]) - 1))) * 100 };
  toneText(); view.poke();
}

// ---- tones strip ----
const comb = $('comb'), pen = comb.getContext('2d'), hzText = (f) => `${f < 100 ? f.toFixed(1) : Math.round(f)} Hz`;
function toneText() {
  const v = now.voice, count = v?.hz.length ?? 0, twins = twin?.preset === now.preset && v;
  $('tone-text').textContent = !v ? 'Working out the tones' : tone >= 0 ? `Tone ${tone + 1} of ${count}, ${hzText(v.hz[tone])}, near ${noteName(v.hz[tone])}`
    : twins ? `Two shapes, the same ${count} tones. Largest difference: ${twin.gap.toFixed(3)} percent.` : `${count} tones, the lowest ${hzText(v.hz[0])}, near ${noteName(v.hz[0])}`;
  comb.setAttribute('aria-valuenow', tone + 1); comb.setAttribute('aria-valuemax', count || 64); comb.setAttribute('aria-valuetext', tone < 0 ? 'All tones together' : $('tone-text').textContent);
  $('prev').disabled = $('next').disabled = !v;
}
const xOf = (f, w) => { const { hz } = now.voice, a = Math.log(hz[0]), b = Math.log(hz.at(-1)); return 6 + ((Math.log(f) - a) / (b - a)) * (w - 12); };
function drawComb(swing) {
  const w = comb.clientWidth, h = comb.clientHeight, r = Math.min(2, devicePixelRatio);
  if (comb.width !== Math.round(w * r) || comb.height !== Math.round(h * r)) { comb.width = Math.round(w * r); comb.height = Math.round(h * r); }
  pen.setTransform(r, 0, 0, r, 0, 0); pen.clearRect(0, 0, w, h);
  if (!now.voice) return;
  const twins = twin?.preset === now.preset, base = twins ? h * 0.7 : h - 4, tall = base - 6, most = lastPush ? Math.max(...lastPush) : 1;
  now.voice.hz.forEach((f, i) => {
    const x = xOf(f, w), rung = lastPush ? lastPush[i] / most : 0, live = swing ? Math.min(1, Math.hypot(swing.re[i], swing.im[i]) * 22) : 0;
    pen.fillStyle = 'rgb(51 6 10 / .55)'; pen.fillRect(x - 1, base - tall * (0.1 + 0.9 * rung), 2, tall * (0.1 + 0.9 * rung));
    pen.fillStyle = '#fff8f3';
    const up = tone === i ? tall : tone >= 0 ? tall * 0.1 : tall * Math.max(0.1, rung * Math.max(live, 0.35)); pen.fillRect(x - (tone === i ? 2.5 : 1), base - up, tone === i ? 5 : 2, up);
    if (twins) pen.fillRect(xOf((f * Math.sqrt(twin.lambda[i])) / Math.sqrt(now.drum.lambda[i]), w) - 1, base + 5, 2, h - base - 9);
  });
}
view.onFrame = (swing) => { drawComb(swing); wobble(swing); };
function pickTone(i) {
  if (!now.drum) return;
  const n = now.voice.hz.length; tone = i < 0 ? -1 : Math.min(n - 1, i); hushTone(); view.hold(tone); toneText();
  if (tone < 0) return;
  wakeAudio();
  const one = Float64Array.from({ length: n }, (_, k) => +(k === tone)), v = { ...now.voice, push: one, decay: one.map(() => 2.2) };
  toneSource = sound(renderHit(v, one.map((x) => x * 0.45), one));
}
$('next').onclick = () => pickTone((tone + 1) % (now.voice?.hz.length ?? 1)); $('prev').onclick = () => pickTone(tone <= 0 ? (now.voice?.hz.length ?? 1) - 1 : tone - 1);
comb.onpointerdown = (e) => { if (!now.voice) return; const x = e.clientX - comb.getBoundingClientRect().left, w = comb.clientWidth; pickTone(now.voice.hz.reduce((b, f, i) => (Math.abs(xOf(f, w) - x) < Math.abs(xOf(now.voice.hz[b], w) - x) ? i : b), 0)); };
comb.onkeydown = (e) => { const to = { ArrowRight: tone + 1, ArrowUp: tone + 1, ArrowLeft: tone - 1, ArrowDown: tone - 1, Home: 0, End: 63, Escape: -1 }[e.key]; if (to === undefined) return; e.preventDefault(); pickTone(Math.max(-1, to)); };

// ---- the title is set in a face whose width can move, so it rings too ----
const letters = ['Any', 'Drum'].flatMap((w) => { const s = document.createElement('span'); $('draw').parentElement.querySelector('h1').append(s); return [...w].map((c) => { const i = document.createElement('i'); i.textContent = c; s.append(i); return i; }); });
let widths = letters.map(() => 100);
function wobble(swing) {
  if (calm.matches || !swing) return;
  const next = letters.map((_, i) => Math.round(100 + Math.max(-48, Math.min(48, (swing.im[i * 2] ?? 0) * 900))));
  letters.forEach((l, i) => { if (next[i] !== widths[i]) l.style.fontStretch = `${next[i]}%`; }); widths = next;
}

// ---- knobs ----
const TEXT = { size: (v) => `${Math.round(cmAcross(v))} cm`, tight: (v) => `${Math.round(pull(v) / 10) * 10} N/m`, ring: (v) => `${ringSeconds(v).toFixed(1)} s`, stick: (v) => (v < 34 ? 'Soft' : v < 72 ? 'Medium' : 'Hard'), loud: (v) => `${v}`, tempo: (v) => `${v}` };
function paint(id) { const e = $(id); e.style.setProperty('--at', `${((e.value - e.min) / (e.max - e.min)) * 100}%`); document.querySelector(`output[for=${id}]`).textContent = TEXT[id](+e.value); }
function showKnobs() { KNOBS.forEach((k, i) => { $(k).value = now.settings[i]; paint(k); }); $('skins').querySelectorAll('input').forEach((r, i) => { r.checked = i === now.settings[4]; }); view.setLook(now.settings[4]); }
function change(i, v) { now = { ...now, settings: now.settings.map((s, k) => (k === i ? v : s)) }; if (now.drum) now = { ...now, voice: voice(now.drum.lambda, now.settings) }; toneText(); view.poke(); }
const again = () => hit(now.spot ?? now.best ?? [0, 0]);
KNOBS.forEach((k, i) => { $(k).oninput = () => { paint(k); change(i, +$(k).value); }; $(k).onchange = again; });
$('skins').insertAdjacentHTML('beforeend', SKINS.map((s, i) => `<label><input type="radio" name="skin" value="${i}">${s.name}</label>`).join(''));
$('skins').onchange = (e) => { change(4, +e.target.value); view.setLook(+e.target.value); again(); };
$('loud').oninput = () => { paint('loud'); setVolume(); }; $('tempo').oninput = () => paint('tempo');
$('knobs').onsubmit = (e) => e.preventDefault();

// ---- playing with pointer and keys ----
let turning = null, cursor = null;
stage.addEventListener('pointerdown', (e) => {
  if (drawing || e.button) return;
  const r = stage.getBoundingClientRect(), spot = view.spotAt(e.clientX - r.left, e.clientY - r.top);
  cursor = null; view.showStick(null);
  if (spot) hit(spot); else { turning = [e.clientX, e.clientY]; stage.setPointerCapture(e.pointerId); }
});
stage.addEventListener('pointermove', (e) => { if (!turning) return; view.turn(turning[0] - e.clientX, e.clientY - turning[1]); turning = [e.clientX, e.clientY]; });
for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, () => { turning = null; });
stage.addEventListener('keydown', (e) => {
  if (drawing) return;
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (d) { e.preventDefault(); const c = cursor ?? now.spot ?? view.middle(), to = [c[0] + d[0] * 0.05, c[1] + d[1] * 0.05]; if (inside(now.outline, ...to)) cursor = to; else cursor = c; view.showStick(cursor); }
  if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); hit(cursor ?? now.spot ?? view.middle()); }
});
function eight() { // eight spots, from the liveliest out to the edge, spread around the skin
  const { nodes } = now.drum, picked = [now.best], n = nodes.length / 2;
  while (picked.length < 8) { let far = 0, at = null; for (let i = 0; i < n; i++) { if (Math.abs(now.drum.modes[i]) < 0.35) continue; const p = [nodes[i * 2], nodes[i * 2 + 1]], d = Math.min(...picked.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))); if (d > far) { far = d; at = p; } } picked.push(at ?? now.best); }
  return picked;
}
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape' && drawing) { stopDrawing(); return; }
  const k = KEYS.indexOf(e.key.toLowerCase());
  if (k >= 0 && now.drum && !drawing) hit(eight()[k]);
  if ('1234'.includes(e.key) && e.key && e.target.type !== 'range') playTrack(tracks[+e.key - 1]);
});

// ---- drawing ----
const paper = $('paper'), ink = paper.getContext('2d');
let drawing = false, line = null;
function startDrawing() {
  drawing = true; stage.classList.add('drawing'); paper.hidden = false; $('draw').textContent = 'Cancel'; view.draw(true); stopLoop(); hushTone(); drawLine();
  say('Draw one closed shape. Let go to stretch the skin.', true); if (innerWidth < 861) stage.scrollIntoView({ block: 'center' });
}
function stopDrawing() { drawing = false; line = null; stage.classList.remove('drawing'); paper.hidden = true; $('draw').textContent = 'Draw a drum'; say(''); view.draw(false); }
function drawLine(bad = false) {
  const r = Math.min(2, devicePixelRatio); paper.width = stage.clientWidth * r; paper.height = stage.clientHeight * r; ink.setTransform(r, 0, 0, r, 0, 0);
  if (!line?.length) return;
  ink.lineWidth = 6; ink.lineJoin = ink.lineCap = 'round'; ink.strokeStyle = bad ? '#33060a' : '#fff8f3'; ink.fillStyle = 'rgb(255 248 243 / .16)'; ink.beginPath(); line.forEach(([x, y]) => ink.lineTo(x, y)); if (!bad) ink.fill(); ink.stroke();
  ink.beginPath(); ink.arc(...line[0], 8, 0, 7); ink.fillStyle = ink.strokeStyle; ink.fill();
}
paper.onpointerdown = (e) => { if (e.button) return; e.preventDefault(); paper.setPointerCapture(e.pointerId); wakeAudio(); const r = paper.getBoundingClientRect(); line = [[e.clientX - r.left, e.clientY - r.top]]; line.id = e.pointerId; say(''); drawLine(); };
paper.onpointermove = (e) => { if (line?.id !== e.pointerId || line.length > 6000) return; const r = paper.getBoundingClientRect(); for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) line.push([p.clientX - r.left, p.clientY - r.top]); drawLine(); };
paper.onpointercancel = () => { line = null; drawLine(); };
paper.onpointerup = (e) => {
  if (line?.id !== e.pointerId) return;
  const done = fromStroke(line.map(([x, y]) => [x, -y]));
  if (done.problem) { line.id = null; drawLine(true); say(PROBLEMS[done.problem], true); return; }
  const k = view.worldPerPixel(), from = { x: (done.centre[0] - stage.clientWidth / 2) * k, y: (done.centre[1] + stage.clientHeight / 2) * k, s: done.scale * k };
  stopDrawing(); waitingHit = { spot: [9, 9], loud: true }; load(done.outline, { from });
};
$('draw').onclick = () => (drawing ? stopDrawing() : startDrawing());

// ---- the beat ----
let tracks = [], playing = null;
const KIT = [
  { k: 'circle', steps: [0, 6, 8, 14], settings: [72, 40, 52, 45, 0] },
  { k: 'heart', steps: [4, 12], settings: [40, 62, 40, 92, 1] },
  { k: 'star', steps: [2, 5, 7, 10, 13, 15], settings: [16, 70, 34, 88, 3] },
];
async function makeTrack({ outline, settings, spot, steps, name }) {
  const drum = await solve(outline), n = drum.nodes.length / 2; let best = 0;
  for (let i = 0; i < n; i++) if (Math.abs(drum.modes[i]) > Math.abs(drum.modes[best])) best = i;
  const full = modesAt(drum, drum.nodes[best * 2], drum.nodes[best * 2 + 1]), at = (spot && modesAt(drum, ...spot)) ?? modesAt(drum, drum.nodes[best * 2] * 0.8 + 0.02, drum.nodes[best * 2 + 1] * 0.8 + 0.05) ?? full;
  return { outline, settings, spot, steps, name, sample: renderHit(voice(drum.lambda, settings), at, full) };
}
function playTrack(t) { if (!t) return; wakeAudio(); sound(t.sample); if (keyOf(t.outline) === keyOf(now.outline) && now.drum) ripple(modesAt(now.drum, ...(t.spot ?? now.best)) ?? now.full); }
function showRows() {
  $('rows').innerHTML = tracks.map((t, r) => `<div class="row" data-r="${r}"><button type="button" data-do="load" aria-label="Put ${t.name} on the stage" title="Put on the stage">${svg(t.outline)}</button><div class="steps" role="group" aria-label="${t.name}">${t.steps.map((on, s) => `<button type="button" data-s="${s}" aria-pressed="${on}" aria-label="Step ${s + 1}">${svg(t.outline)}</button>`).join('')}</div><button type="button" data-do="drop" aria-label="Remove ${t.name}" title="Remove"><svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11"/></svg></button></div>`).join('');
  $('add').disabled = tracks.length >= 4; $('add').title = tracks.length >= 4 ? 'The beat holds four drums. Remove one first.' : ''; $('save-loop').disabled = $('play').disabled = !tracks.length; if (!tracks.length) stopLoop();
}
$('rows').onclick = (e) => {
  const b = e.target.closest('button'), r = +b?.closest('.row').dataset.r, t = tracks[r];
  if (!t) return;
  if (b.dataset.s) { const s = +b.dataset.s, on = !t.steps[s]; tracks = tracks.map((x, i) => (i === r ? { ...x, steps: x.steps.map((v, k) => (k === s ? on : v)) } : x)); b.setAttribute('aria-pressed', String(on)); if (on && !playing) playTrack(tracks[r]); }
  else if (b.dataset.do === 'drop') { tracks = tracks.filter((_, i) => i !== r); showRows(); $('add').focus(); }
  else { if (drawing) stopDrawing(); waitingHit = { spot: t.spot ?? [9, 9], loud: true }; load(t.outline, { settings: t.settings, spot: t.spot, preset: Object.keys(PRESET_OUTLINES).find((k) => PRESET_OUTLINES[k] === t.outline) ?? null }); }
};
$('add').onclick = async () => {
  if (!now.drum) return;
  const mark = tracks.length, name = now.preset ? PRESETS[now.preset].name : 'your drum';
  const t = await makeTrack({ outline: now.outline, settings: now.settings, spot: now.spot ?? now.best, name, steps: Array.from({ length: STEPS }, (_, s) => s % 4 === [0, 2, 3, 1][mark % 4]) });
  if (tracks.length < 4) { tracks = [...tracks, t]; showRows(); say('Added. Press the steps where it should play.'); }
};
function schedule() {
  while (playing.next < audio.currentTime + 0.12) {
    const s = playing.step, when = playing.next;
    for (const t of tracks) if (t.steps[s]) playing.live.push(sound(t.sample, when));
    playing.live = playing.live.slice(-64);
    setTimeout(() => { if (playing) light(s); }, Math.max(0, (when - audio.currentTime) * 1000));
    playing.next += stepSeconds(+$('tempo').value); playing.step = (s + 1) % STEPS;
  }
}
function light(s) {
  document.querySelectorAll('.steps .now').forEach((b) => b.classList.remove('now'));
  if (s < 0) return;
  document.querySelectorAll(`.steps [data-s="${s}"]`).forEach((b) => b.classList.add('now'));
  if (now.drum && !drawing) for (const t of tracks) if (t.steps[s] && (t.outline === now.outline || keyOf(t.outline) === keyOf(now.outline))) ripple(modesAt(now.drum, ...(t.spot ?? now.best)) ?? now.full);
}
function stopLoop() { if (!playing) return; clearInterval(playing.timer); playing.live.forEach((s) => { try { s.stop(); } catch { /* it had already ended */ } }); playing = null; $('play').textContent = 'Play'; light(-1); }
$('play').onclick = () => {
  if (playing) { stopLoop(); return; }
  wakeAudio(); playing = { step: 0, next: audio.currentTime + 0.08, live: [], timer: setInterval(() => schedule(), 25) }; $('play').textContent = 'Stop'; schedule();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) stopLoop(); });

// ---- saving and sharing ----
function save(samples, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([wav(samples)], { type: 'audio/wav' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); say(`Saved ${name}`); }
$('save-hit').onclick = () => { if (now.drum) save(renderHit(now.voice, modesAt(now.drum, ...(now.spot ?? now.best)), now.full), 'any-drum-hit.wav'); };
$('save-loop').onclick = () => save(mixLoop(tracks, +$('tempo').value), 'any-drum-beat.wav');
$('link').onclick = async () => {
  history.replaceState(null, '', `#${pack(now.outline, now.settings)}`);
  try { await navigator.clipboard.writeText(location.href); say('Link copied. It holds this drum and its sound.'); } catch { say('The link is in the address bar. Copy it from there.'); }
};
$('sand').onclick = () => { const on = $('sand').getAttribute('aria-pressed') !== 'true'; $('sand').setAttribute('aria-pressed', String(on)); view.sand(on); };
$('above').onclick = () => { const on = $('above').getAttribute('aria-pressed') !== 'true'; $('above').setAttribute('aria-pressed', String(on)); view.fromAbove(on); };

// ---- start ----
$('shapes').innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button type="button" data-k="${k}" aria-pressed="false">${svg(PRESET_OUTLINES[k])}${p.name}</button>`).join('');
$('shapes').onclick = (e) => { const k = e.target.closest('button')?.dataset.k; if (!k) return; if (drawing) stopDrawing(); waitingHit = { spot: [9, 9], loud: true }; wakeAudio(); load(PRESET_OUTLINES[k], { preset: k }); };
['loud', 'tempo'].forEach(paint);
function open() {
  const shared = location.hash.length > 1 ? unpack(location.hash) : null, opening = shared ? load(shared.outline, { settings: shared.settings }) : load(PRESET_OUTLINES.cat, { preset: 'cat' });
  if (location.hash.length > 1 && !shared) opening.then(() => say(PROBLEMS.broken));
  waitingHit = { spot: shared ? [9, 9] : [-0.2, 0.12], loud: false }; // a silent first hit, so the page shows what it does
  return opening;
}
addEventListener('hashchange', open);
open().then(async () => { // one at a time, so a shape picked meanwhile never waits long
  for (const { k, steps, settings } of KIT) {
    const t = await makeTrack({ outline: PRESET_OUTLINES[k], settings, spot: null, name: PRESETS[k].name, steps: Array.from({ length: STEPS }, (_, s) => steps.includes(s)) });
    if (tracks.length < 4) { tracks = [...tracks, t]; showRows(); }
  }
});
showRows();
let hints = [[0.22, -0.25], [-0.28, -0.12], [0.05, 0.3]]; // a few more silent hits, until someone plays
const stopHints = () => { hints = []; };
['pointerdown', 'keydown', 'click'].forEach((t) => addEventListener(t, stopHints, { once: true, capture: true }));
const hinting = setInterval(() => { if (!hints.length || calm.matches) { clearInterval(hinting); return; } if (now.drum && !document.hidden) { hit(hints[0], { loud: false }); hints = hints.slice(1); } }, 3200);
