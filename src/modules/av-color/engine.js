// Built by scripts/build-avc.mjs from vendor/avc-engine/ (the Audio Visual Color Project's engine) and
// vendor/avc-host.js. Edit those, not this file.
const AVC = (() => {
// util.js: small helpers shared by every engine file.
//
// `events` is how the engine tells its host (the studio page, Max, or the tests) that something happened:
// the host calls events.on("hit", fn) and the engine calls events.emit("hit", …). Also number and color helpers.

const events = {
  listeners: {},
  on(name, fn) { (this.listeners[name] ||= []).push(fn); },
  emit(name, ...args) { for (const fn of this.listeners[name] || []) fn(...args); },
};

// ===== numbers =====
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = n => +(+n).toFixed(2);                         // 2 decimals, for messages
const nums = s => String(s).split(/[\s,]+/).map(Number).filter(n => n > 0);
// a repeatable random sequence from a seed (each vgraph's "random" value)
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ===== colors: "#rrggbb" text, or [r, g, b] 0..255 so they can blend =====
const rgbOf = hex => { const n = parseInt((hex || "#000000").slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const toHex = c => "#" + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const brightness = hex => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; };
function hsl(hex) {                                         // [hue 0..360, saturation 0..100, lightness 0..100]
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s * 100, l * 100];
}
function rgbOfHsl(h, s, l) {                                // hue 0..360, saturation and lightness 0..100 → [r, g, b]
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map(v => Math.round(v * 255));
}

// project.js: a piece's settings, and loading and saving a whole piece.
//
// A saved piece is one JSON object (projectData). loadProject reads one back, filling in anything an older
// version didn't have. The lists at the bottom (MODES, SOURCES, TARGETS, SCALES …) are the choices the
// studio's menus offer.

function defaultProject() {
  return {
    settings: {
      seed: 7, background: "#ff0010", palette: { W: "#ffffff", B: "#111111", R: "#ff0010", Y: "#f2c230" }, hidden: [],
      scale: "pentatonic", root: 0, notes: [0, 2, 4, 7, 9],                   // notes: pitch classes, 0 = C
      changes: [], notesIn: "jump",                                           // changes: the scale over time
      mode: "sweep", direction: "lr", ending: "loop", tempo: 100, speed: 1, playline: true, lines: 1, lineGap: 4,
      channelBy: "voice", listenCh: 16, knobCC: 1, seqRepeat: 0,
    },
    // Envelopes, in beats. Every vgraph runs its own copy each time it plays. "Main" is also each note's volume.
    envs: [
      { id: 1, name: "Main", a: 0.05, d: 0.4, s: 0.7, r: 1.5, cycle: false },
      { id: 2, name: "Pop", a: 0.02, d: 0.6, s: 0, r: 0.3, cycle: false },
      { id: 3, name: "Swell", a: 2, d: 0, s: 1, r: 3, cycle: false },
    ],
    // Connections run top to bottom; a later one can add to or multiply what an earlier one made.
    conns: [
      conn({ to: "pitch", from: "bright", lo: 55, hi: 79 }),
      conn({ to: "pitch", from: "height", lo: 0, hi: 12, flip: true, combine: "add" }),
      conn({ to: "loudness", from: "bright", lo: 60, hi: 110 }),
      conn({ to: "length", from: "width", lo: 0.3, hi: 1 }),
      conn({ to: "pan", from: "time", lo: -0.8, hi: 0.8 }),
      conn({ to: "cutoff", from: "one", lo: 500, hi: 6000, env: 2, curve: "in" }),
      conn({ to: "alpha", from: "one", lo: 0.3, hi: 1, env: 1 }),
      conn({ to: "size", from: "one", lo: 1, hi: 1.5, env: 2, curve: "in" }),
      conn({ to: "lift", from: "random", lo: 0, hi: 1, env: 2, curve: "in" }),
    ],
    channels: [],
    sequence: [],
  };
}
// A connection: { to, from, lo, hi }, plus flip, env (envelope id), curve, combine (set, add, mul), through and
// blend (for color: palette letters, "blend" or "steps"), cc (MIDI controller, 0: none).
function conn(o) {
  return { flip: false, env: 0, curve: "lin", combine: "set", through: "B W", blend: "blend", cc: 0, ...o };
}

// ===== the project now =====
let { settings, envs, conns, sequence, channels } = defaultProject();
const knobs = new Array(8).fill(0);   // 0..1, set from outside (Max, MIDI CC); a source like any other
const noteIn = { pitch: 60, vel: 0 }; // the last note from outside; velocity 0 once it's let go
const GATE = -1;                      // as an envelope id: on while the note is held, off after

function loadProject(data, { keepEdits = false } = {}) {   // keepEdits: the vgraph edits from outside stay
  const d = defaultProject();
  const old = data.settings || {};                          // pieces from before "notes": their scale, in C
  if (old.scale && !old.notes) {
    const renamed = { minor: "natural minor", whole: "whole tone" };
    old.notes = scaleFrom(renamed[old.scale] || old.scale, 0);
  }
  settings = { ...d.settings, ...old };
  settings.palette = { ...(old.palette || d.settings.palette) };
  settings.hidden = [...(old.hidden || [])];
  if (!(settings.mode in MODES)) settings.mode = "sweep";    // a way of playing from an older version
  envs = data.envs || d.envs;
  // connections from an older version: ones the engine no longer has are dropped
  const known = c => TARGETS[c.to] && (SOURCES[c.from] || c.from.startsWith("data:"));
  conns = (data.conns || d.conns).filter(known).map(conn);
  sequence = data.sequence || [];
  channels = data.channels || [];
  grid = { ...defaultGrid(), ...(data.grid || {}) };
  library = data.library || defaultLibrary();
  editing = 0;
  loadCombinatorics(data.library ? data.combinatorics : {}, keepEdits); // a piece from before the library starts fresh here
}
const projectData = () => ({ app: "audio-visual-color-project", version: 3, settings, envs, conns,
  sequence, channels, grid, library, combinatorics: combinatoricsData() });

// ===== vocabulary =====
// How it plays (settings.mode; player.js)
const MODES = { sweep: "sweep across", ripple: "ripple out from a point", scatter: "scatter (random vgraphs)", listen: "listen (only what's sent in)" };
// Sources: what a connection can come from. Each gives 0..1 (mapping.js: source). Also "data:<field>" (a column of
// the table).
const SOURCE_GROUPS = {
  "the vgraph": { width: "width", height: "height on page", time: "place in time", bar: "place in its voice", voice: "voice in its phrase", phrase: "phrase number", random: "random (per vgraph)" },
  "its color so far": { bright: "color brightness", hue: "color hue", sat: "color saturation" },
  "over time": { gate: "gate (on while held)", played: "played yet", wave: "slow wave", count: "times played", one: "full amount" },
  "its sound so far": { pitch: "its pitch", loud: "its loudness" },
  "from outside (MIDI / Max)": { notein: "note in (pitch)", velin: "note in (velocity)", ...Object.fromEntries(knobs.map((_, i) => ["knob" + (i + 1), "knob " + (i + 1)])) },
};
const SOURCES = Object.assign({}, ...Object.values(SOURCE_GROUPS));
const TIMED = new Set(["gate", "played", "wave", "count"]);   // only mean something while playing
const CURVES = { lin: "straight", smooth: "smooth (S)", in: "slow start", out: "fast start", steps: "steps (4)" };
const COMBINE = { set: "set", add: "add to", mul: "multiply" };
// Targets: what a connection can change. g = sound or look; lo, hi = the range a new one starts with.
const TARGETS = {
  pitch: { label: "Pitch", g: "sound", lo: 48, hi: 84, unit: "MIDI" },
  loudness: { label: "Loudness", g: "sound", lo: 40, hi: 120, unit: "velocity" },
  length: { label: "Length", g: "sound", lo: 0.25, hi: 1, unit: "× its time" },
  pan: { label: "Pan", g: "sound", lo: -0.8, hi: 0.8, unit: "left … right" },
  cutoff: { label: "Brightness (filter)", g: "sound", lo: 400, hi: 8000, unit: "Hz" },
  echo: { label: "Echo", g: "sound", lo: 0, hi: 0.7, unit: "send" },
  color: { label: "Color", g: "look", color: true },
  hue: { label: "Hue shift", g: "look", lo: 0, hi: 60, unit: "degrees" },
  light: { label: "Lightness", g: "look", lo: 0, hi: 30, unit: "% lighter" },
  alpha: { label: "Opacity", g: "look", lo: 0.3, hi: 1, unit: "" },
  size: { label: "Size", g: "look", lo: 1, hi: 1.5, unit: "× height" },
  stretch: { label: "Stretch width", g: "look", lo: 1, hi: 1.5, unit: "× width" },
  lift: { label: "Move up", g: "look", lo: 0, hi: 1, unit: "units" },
  move: { label: "Move sideways", g: "look", lo: 0, hi: 1, unit: "units" },
  rotate: { label: "Rotate", g: "look", lo: 0, hi: 30, unit: "degrees" },
  outline: { label: "Outline", g: "look", lo: 0, hi: 1, unit: "" },
};
const LOOK_REST = { hue: 0, light: 0, alpha: 1, size: 1, stretch: 1, lift: 0, move: 0, rotate: 0, outline: 0 };
const DEFAULT_SOUND = { pitch: 60, loudness: 90, length: 1, pan: 0, cutoff: 6000, echo: 0 };
// Scales, as steps above the key
const SCALES = {
  "major": [0, 2, 4, 5, 7, 9, 11], "natural minor": [0, 2, 3, 5, 7, 8, 10], "harmonic minor": [0, 2, 3, 5, 7, 8, 11],
  "melodic minor": [0, 2, 3, 5, 7, 9, 11],
  "dorian": [0, 2, 3, 5, 7, 9, 10], "phrygian": [0, 1, 3, 5, 7, 8, 10], "lydian": [0, 2, 4, 6, 7, 9, 11],
  "mixolydian": [0, 2, 4, 5, 7, 9, 10], "locrian": [0, 1, 3, 5, 6, 8, 10],
  "pentatonic": [0, 2, 4, 7, 9], "minor pentatonic": [0, 3, 5, 7, 10], "blues": [0, 3, 5, 6, 7, 10],
  "whole tone": [0, 2, 4, 6, 8, 10], "diminished (half-whole)": [0, 1, 3, 4, 6, 7, 9, 10], "diminished (whole-half)": [0, 2, 3, 5, 6, 8, 9, 11],
  "augmented": [0, 3, 4, 7, 8, 11], "prometheus": [0, 2, 4, 6, 9, 10], "double harmonic": [0, 1, 4, 5, 7, 8, 11],
  "hungarian minor": [0, 2, 3, 6, 7, 8, 11], "hirajoshi": [0, 2, 3, 7, 8], "in sen": [0, 1, 5, 7, 10], "pelog": [0, 1, 3, 7, 8],
  "major triad": [0, 4, 7], "minor triad": [0, 3, 7], "fifths": [0, 7], "chromatic": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const scaleFrom = (name, root) => (SCALES[name] || []).map(s => (s + root) % 12).sort((a, b) => a - b);
// which named scale these notes are, in this key ("custom" if none)
function scaleName(notes, root) {
  const key = [...notes].sort((a, b) => a - b).join();
  return Object.keys(SCALES).find(n => scaleFrom(n, root).join() === key) || "custom";
}

// geometry.js: geometries, the outlines objects are drawn with.
//
// A geometry is an SVG path inside a 1 × 1 box (0,0 is the top left); each vgraph stretches it to its own size.
// Geometries drawn in the studio also keep their points, as parts: lists of [x, y, round], where round 1 makes
// the point a curve's pull and 0 a corner. A part inside another part is a hole.

const GEOMETRIES = {
  bar: "M0 0H1V1H0Z",
  ellipse: "M0.5 0C0.776 0 1 0.224 1 0.5C1 0.776 0.776 1 0.5 1C0.224 1 0 0.776 0 0.5C0 0.224 0.224 0 0.5 0Z",
  triangle: "M.5 0L1 1H0Z",
  diamond: "M.5 0L1 .5L.5 1L0 .5Z",
  "half circle": "M0 1C0 0.448 0.224 0 0.5 0C0.776 0 1 0.448 1 1Z",
  plus: "M.35 0H.65V.35H1V.65H.65V1H.35V.65H0V.35H.35Z",
};

const n4 = v => { const r = Math.round(v * 10000) / 10000; return String(r === 0 ? 0 : r); };   // 4 decimals
const areaOf = pts => pts.reduce((a, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return a + x * y2 - x2 * y; }, 0) / 2;
function insidePts([x, y], pts) {                           // is the point inside the outline?
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// points → path. Holes are wound the other way round from what they're in, so a "nonzero" fill leaves them empty.
function pathFromParts(parts) {
  const closed = parts.filter(p => p.length >= 3);
  return closed.map(p => {
    const depth = closed.filter(q => q !== p && insidePts(p[0], q)).length;
    const want = depth % 2 ? -1 : 1, pts = Math.sign(areaOf(p)) === want ? p : [...p].reverse();
    const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], at = ([x, y]) => `${n4(x)} ${n4(y)}`;
    let d = pts[0][2] ? `M${at(mid(pts[n - 1], pts[0]))}Q${at(pts[0])} ${at(mid(pts[0], pts[1]))}` : `M${at(pts[0])}`;
    for (let i = 1; i < n; i++) {
      const p = pts[i];
      d += p[2] ? `L${at(mid(pts[i - 1], p))}Q${at(p)} ${at(mid(p, pts[(i + 1) % n]))}` : `L${at(p)}`;
    }
    return d + "Z";
  }).join("");
}

// path → the steps to trace it, for a renderer: [["M", [x, y]], ["L", [x, y]], ["C", [x1, y1], [x2, y2], [x, y]], ["Z"]].
// H and V become lines and Q becomes a cubic curve, so a renderer needs only those four.
const tracedPaths = new Map();
function traceOf(d) {
  if (tracedPaths.has(d)) return tracedPaths.get(d);
  const t = String(d).match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g) || [], steps = [];
  let cmd = "M", x = 0, y = 0, startX = 0, startY = 0, i = 0;
  const number = () => +t[i++];
  const pointAt = rel => { const px = number(), py = number(); return rel ? [x + px, y + py] : [px, py]; };
  while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) cmd = t[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === "Z") { steps.push(["Z"]); x = startX; y = startY; continue; }
    if (C === "M") { [x, y] = pointAt(rel); startX = x; startY = y; steps.push(["M", [x, y]]); cmd = rel ? "l" : "L"; }
    else if (C === "L") { [x, y] = pointAt(rel); steps.push(["L", [x, y]]); }
    else if (C === "H") { const v = number(); x = rel ? x + v : v; steps.push(["L", [x, y]]); }
    else if (C === "V") { const v = number(); y = rel ? y + v : v; steps.push(["L", [x, y]]); }
    else if (C === "C") { const a = pointAt(rel), b = pointAt(rel), end = pointAt(rel); steps.push(["C", a, b, end]); [x, y] = end; }
    else if (C === "Q") {              // a quadratic curve as a cubic: its control points two thirds of the way to the pull
      const pull = pointAt(rel), end = pointAt(rel), toward = (from, k) => from + (pull[k] - from) * 2 / 3;
      steps.push(["C", [toward(x, 0), toward(y, 1)], [toward(end[0], 0), toward(end[1], 1)], end]);
      [x, y] = end;
    } else break;                      // a command the engine doesn't trace (an arc): stop here
  }
  tracedPaths.set(d, steps);
  return steps;
}

// path → points, for paths of straight lines (M L H V Z). Returns null for a path with curves: the studio page
// follows those with round points (it can measure a curve; the engine can't).
function partsFromPath(d) {
  const t = String(d).match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g) || [];
  if (t.some(w => /^[a-z]$/i.test(w) && !/[mlhvz]/i.test(w))) return null;
  const parts = []; let cur = null, x = 0, y = 0, sx = 0, sy = 0, cmd = "M", i = 0;
  while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) cmd = t[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === "Z") { if (cur) parts.push(cur); cur = null; x = sx; y = sy; continue; }
    const a = +t[i++];
    if (C === "M") { if (cur) parts.push(cur); x = rel ? x + a : a; y = rel ? y + +t[i] : +t[i]; i++; sx = x; sy = y; cur = [[x, y, 0]]; cmd = rel ? "l" : "L"; }
    else if (C === "L") { x = rel ? x + a : a; y = rel ? y + +t[i] : +t[i]; i++; cur?.push([x, y, 0]); }
    else if (C === "H") { x = rel ? x + a : a; cur?.push([x, y, 0]); }
    else if (C === "V") { y = rel ? y + a : a; cur?.push([x, y, 0]); }
    else break;
  }
  if (cur) parts.push(cur);
  return parts.map(p => p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1] ? p.slice(0, -1) : p).filter(p => p.length >= 3);
}

// Shapes to start from, as points. ringPts: n points round the middle, at radius r (a number, or one per point).
const ringPts = (n, r, round = 0, turn = -Math.PI / 2, cx = 0.5, cy = 0.5) =>
  Array.from({ length: n }, (_, i) => { const a = turn + i * 2 * Math.PI / n, rr = typeof r === "function" ? r(i) : r; return [cx + rr * Math.cos(a), cy + rr * Math.sin(a), round]; });
const SHAPE_PRESETS = {
  rectangle: () => [[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]],
  ellipse: () => [ringPts(8, 0.54, 1, -Math.PI / 2)],
  triangle: () => [[[0.5, 0, 0], [1, 1, 0], [0, 1, 0]]],
  diamond: () => [[[0.5, 0, 0], [1, 0.5, 0], [0.5, 1, 0], [0, 0.5, 0]]],
  hexagon: () => [ringPts(6, 0.5)],
  octagon: () => [ringPts(8, 0.5, 0, -Math.PI / 2 + Math.PI / 8)],
  star: () => [ringPts(10, i => i % 2 ? 0.2 : 0.5)],
  cross: () => [[[.35, 0, 0], [.65, 0, 0], [.65, .35, 0], [1, .35, 0], [1, .65, 0], [.65, .65, 0], [.65, 1, 0], [.35, 1, 0], [.35, .65, 0], [0, .65, 0], [0, .35, 0], [.35, .35, 0]]],
  frame: () => [[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [[.25, .25, 0], [.75, .25, 0], [.75, .75, 0], [.25, .75, 0]]],
  ring: () => [ringPts(8, 0.54, 1), ringPts(8, 0.27, 1)],
  arch: () => [[[0, 1, 0], [0, .4, 0], [0, 0, 1], [1, 0, 1], [1, .4, 0], [1, 1, 0], [.7, 1, 0], [.7, .5, 0], [.7, .3, 1], [.3, .3, 1], [.3, .5, 0], [.3, 1, 0]]],
  lines: () => [0, 1, 2, 3].map(k => [[0, k / 4 + .04, 0], [1, k / 4 + .04, 0], [1, k / 4 + .2, 0], [0, k / 4 + .2, 0]]),
};

// phrases.js: the grid, the phrase library, and building the piece's vgraphs from them.
//
//   grid      columns and rows of points. Widths and heights repeat ("2 1 1"); warp moves single points.
//   library   the phrases: { id, name, items }. Phrase 0 is the canvas, the piece itself. An item is either
//             a vgraph as the library keeps it, { obj (its object), a, b (two grid points), c (color letter) },
//             or another phrase placed here, { phrase, at, steps, morph }.
//
// buildPiece() flattens all of that into piece.vgraphs: one per item, wherever the placements put it.

function defaultGrid() { return { cols: 40, rows: 22, widths: "1", heights: "1", warp: {}, show: true }; }
function defaultLibrary() {
  const bar = (i0, j0, i1, j1, c) => ({ obj: 0, a: [i0, j0], b: [i1, j1], c });
  return [
    { id: 0, name: "canvas", items: [
      { phrase: 1, at: [2, 4], steps: [] },
      { phrase: 1, at: [15, 4], steps: [{ kind: "mirror" }] },
      { phrase: 1, at: [28, 4], steps: [{ kind: "mirror" }, { kind: "flip" }, { kind: "recolor", from: "W", to: "Y" }] },
    ] },
    { id: 1, name: "A", items: [
      bar(0, 0, 3, 1, "B"), bar(0, 2, 3, 3, "W"), bar(0, 4, 3, 5, "B"),
      bar(4, 1, 6, 2, "W"), bar(4, 5, 6, 6, "Y"),
      bar(7, 3, 10, 4, "B"), bar(7, 7, 10, 8, "W"), bar(7, 9, 10, 10, "B"),
    ] },
  ];
}
let grid = defaultGrid(), library = defaultLibrary();
let editing = 0;                       // the phrase that is the piece (0 = the canvas); the studio edits this one

// The steps (transformations) and their fields; `start` is what a new one starts with.
const STEPS = {
  move: { label: "move", fields: { x: "across", y: "down" }, start: { x: 2, y: 0 } },
  mirror: { label: "mirror", fields: {} },
  flip: { label: "flip upside down", fields: {} },
  turn: { label: "quarter turn", fields: {} },
  stretch: { label: "stretch", fields: { x: "× across", y: "× down" }, start: { x: 2, y: 1 } },
  repeat: { label: "repeat", fields: { n: "times", dir: "", gap: "gap" }, start: { n: 2, dir: "across", gap: 1 } },
  recolor: { label: "recolor", fields: { from: "", to: "→" }, start: { from: "*", to: "W" } },
  nextColors: { label: "next colors", fields: {} },
  swap: { label: "swap object", fields: { from: "", to: "→" }, start: { from: -1, to: 0 } },
  thin: { label: "keep every", fields: { n: "th" }, start: { n: 2 } },
};

// ===== the grid =====
let gridX = [], gridY = [];            // where each column and row line is, in units
function lines(pattern, n) {
  const p = nums(pattern).length ? nums(pattern) : [1], at = [0];
  for (let k = 0; k < n; k++) at.push(at[k] + p[k % p.length]);
  return at;
}
function layoutGrid() { gridX = lines(grid.widths, grid.cols); gridY = lines(grid.heights, grid.rows); }
function along(at, i) {                // past the edge, keep the last spacing
  const n = at.length - 1;
  if (i < 0) return at[0] + i * (at[1] - at[0]);
  if (i > n) return at[n] + (i - n) * (at[n] - at[n - 1]);
  return at[i];
}
// where grid point i, j is, in units (warp included)
function gridPoint(i, j) {
  const w = grid.warp[i + "," + j] || [0, 0];
  return [along(gridX, i) + w[0], along(gridY, j) + w[1]];
}
// between grid points too (a morphing vgraph travels along the grid)
function point(i, j) {
  const i0 = Math.floor(i), j0 = Math.floor(j), s = i - i0, t = j - j0;
  if (!s && !t) return gridPoint(i, j);
  const p00 = gridPoint(i0, j0), p10 = gridPoint(i0 + 1, j0), p01 = gridPoint(i0, j0 + 1), p11 = gridPoint(i0 + 1, j0 + 1);
  return [0, 1].map(k => (1 - s) * (1 - t) * p00[k] + s * (1 - t) * p10[k] + (1 - s) * t * p01[k] + s * t * p11[k]);
}

// ===== the library =====
const phraseById = id => library.find(p => p.id === id);
const editRoot = () => phraseById(editing) || phraseById(0);
function nextName() {                  // A, B, … Z, A2, B2, …
  for (let n = 0; ; n++) {
    const name = String.fromCharCode(65 + n % 26) + (n >= 26 ? Math.floor(n / 26) + 1 : "");
    if (!library.some(p => p.name === name)) return name;
  }
}
function newPhrase(fields = {}) {
  const p = { id: Math.max(...library.map(q => q.id)) + 1, name: nextName(), items: [], ...fields };
  library.push(p); return p;
}
// does phrase `id` use phrase `target` anywhere inside it? (so a phrase is never placed inside itself)
function uses(id, target, depth = 0) {
  const p = phraseById(id);
  if (!p || depth > 20) return false;
  if (id === target) return true;
  return p.items.some(it => it.phrase != null && uses(it.phrase, target, depth + 1));
}
function removePhrase(id) {
  library = library.filter(p => p.id !== id);
  for (const p of library) p.items = p.items.filter(it => it.phrase !== id);
  if (!phraseById(editing)) editing = 0;
}

// ===== a phrase's items, in its own grid points =====
const norm = o => {                    // corners in order, at least one point wide and tall
  const a = [Math.min(o.a[0], o.b[0]), Math.min(o.a[1], o.b[1])], b = [Math.max(o.a[0], o.b[0]), Math.max(o.a[1], o.b[1])];
  if (b[0] === a[0]) b[0]++;
  if (b[1] === a[1]) b[1]++;
  return { ...o, a, b };
};
const shifted = (o, [x, y]) => ({ ...o, a: [o.a[0] + x, o.a[1] + y], b: [o.b[0] + x, o.b[1] + y] });
function objectsOf(id, depth = 0) {
  const p = phraseById(id);
  if (!p || depth > 20) return [];
  const out = [];
  for (const it of p.items) {
    if (it.phrase != null) out.push(...placed(it, depth + 1));
    else out.push({ obj: it.obj, a: it.a, b: it.b, c: it.c, src: it, layer: p.name });
  }
  return out;
}
// a placed phrase's items, transformed by its steps, where it's placed
const placed = (it, depth = 0) => transform(objectsOf(it.phrase, depth), it.steps || []).map(o => shifted(o, it.at));
const extent = objs => [Math.min(...objs.map(o => o.a[0])), Math.min(...objs.map(o => o.a[1])), Math.max(...objs.map(o => o.b[0])), Math.max(...objs.map(o => o.b[1]))];
// apply steps in order; mirror, flip, turn and stretch work within the items' own extent
function transform(objs, steps) {
  for (const s of steps) {
    if (!objs.length) break;
    const [i0, j0, i1, j1] = extent(objs), corners = f => o => norm({ ...o, a: f(o.a), b: f(o.b) });
    switch (s.kind) {
      case "move": objs = objs.map(o => shifted(o, [+s.x || 0, +s.y || 0])); break;
      case "mirror": objs = objs.map(corners(([i, j]) => [i0 + i1 - i, j])); break;
      case "flip": objs = objs.map(corners(([i, j]) => [i, j0 + j1 - j])); break;
      case "turn": objs = objs.map(corners(([i, j]) => [i0 + j1 - j, j0 + i - i0])); break;
      case "stretch": {
        const kx = +s.x || 1, ky = +s.y || 1;
        objs = objs.map(corners(([i, j]) => [i0 + Math.round((i - i0) * kx), j0 + Math.round((j - j0) * ky)]));
        break;
      }
      case "repeat": {
        const gap = +s.gap || 0, times = clamp(+s.n || 1, 1, 32);
        const step = s.dir === "down" ? [0, j1 - j0 + gap] : [i1 - i0 + gap, 0];
        const copy = k => objs.map(o => shifted(o, [step[0] * k, step[1] * k]));
        objs = Array.from({ length: times }, (_, k) => copy(k)).flat();
        break;
      }
      case "recolor": objs = objs.map(o => s.from === "*" || o.c === s.from ? { ...o, c: s.to } : o); break;
      case "nextColors": {
        const letters = Object.keys(settings.palette);
        objs = objs.map(o => ({ ...o, c: letters[(letters.indexOf(o.c) + 1) % letters.length] }));
        break;
      }
      case "swap": objs = objs.map(o => +s.from === -1 || o.obj === +s.from ? { ...o, obj: +s.to } : o); break;
      case "thin": objs = objs.filter((_, k) => k % Math.max(1, +s.n || 1) === 0); break;
    }
  }
  return objs;
}

// ===== the four forms: original, retrograde (mirror), inversion (flip), retrograde inversion =====
const FORMS = {
  P: { name: "original", steps: [] },
  R: { name: "retrograde", steps: ["mirror"] },
  I: { name: "inversion", steps: ["flip"] },
  RI: { name: "retrograde inversion", steps: ["mirror", "flip"] },
};
const isFormStep = s => s.kind === "mirror" || s.kind === "flip";
// which form a placement is in (an even number of mirrors or flips cancels out)
function formOf(it) {
  const count = kind => (it.steps || []).filter(s => s.kind === kind).length % 2;
  return (count("mirror") ? "R" : "") + (count("flip") ? "I" : "") || "P";
}
// put a placement in a form, keeping its other steps (recolor, swap …)
function setForm(it, form) {
  const others = (it.steps || []).filter(s => !isFormStep(s));
  it.steps = [...FORMS[form].steps.map(kind => ({ kind })), ...others];
}
// lay a phrase out across the canvas in these forms, left to right, `gap` points apart: the canvas becomes that row
function layOutForms(phraseId, forms, gap = 2) {
  const objs = objectsOf(phraseId);
  if (!objs.length) return;
  const [i0, j0, i1, j1] = extent(objs), width = i1 - i0, height = j1 - j0;
  grid.cols = Math.max(grid.cols, gap + forms.length * (width + gap));
  grid.rows = Math.max(grid.rows, height + 2);
  const top = Math.round((grid.rows - height) / 2) - j0;
  phraseById(0).items = forms.map((form, n) => {
    const it = { phrase: phraseId, at: [gap + n * (width + gap) - i0, top], steps: [] };
    setForm(it, form);
    return it;
  });
}

// ===== the piece: phrases → voices → vgraphs =====
let piece;                             // { phrases, voices, vgraphs, W, H }; rebuilt by generate() (player.js)
// Each placed phrase becomes a phrase of the piece, its columns voices, its items vgraphs. A vgraph has its box
// (x, y, w, h, and quad if warped), obj, c (color letter), voice { phrase, index, of, n, count }, k (place in its
// voice), rnd, layer, and src / top (the items it came from).
function buildPiece() {
  layoutGrid();
  const root = editRoot();

  // 1. Collect the vgraphs-to-be in groups: one per placed phrase, and one for the root's own loose ones.
  //    `top` is which of the root's items each one came from.
  const groups = [], loose = [];
  root.items.forEach((it, top) => {
    if (it.phrase == null) return loose.push({ obj: it.obj, a: it.a, b: it.b, c: it.c, src: it, layer: root.name, top });
    const morphs = it.morph && it.morph.by !== "off" && it.steps?.length;
    const objs = morphs ? morphing(it) : placed(it);
    groups.push({ name: phraseById(it.phrase)?.name ?? "?", objs: objs.map(o => ({ ...o, top })) });
  });
  if (loose.length) groups.push({ name: root.id === 0 ? "·" : root.name, objs: loose });

  // 2. Left to right, each group becomes a phrase of the piece; the same phrase again is A′, A″ …
  const leftEdge = gr => Math.min(...gr.objs.map(o => point(o.a[0], o.a[1])[0]));
  const ordered = groups.filter(gr => gr.objs.length).sort((p, q) => leftEdge(p) - leftEdge(q));
  const rand = rng(settings.seed), phrases = [], voices = [], vgraphs = [];
  ordered.forEach((gr, p) => {
    const timesBefore = ordered.slice(0, p).filter(x => x.name === gr.name).length;

    // 3. Its columns are voices, left to right; in each, the items top to bottom are its vgraphs.
    const columns = new Map();
    for (const o of gr.objs) {
      if (!columns.has(o.a[0])) columns.set(o.a[0], []);
      columns.get(o.a[0]).push(o);
    }
    const mine = [];
    [...columns.keys()].sort((x, y) => x - y).forEach((key, index, all) => {
      const column = columns.get(key).sort((x, y) => x.a[1] - y.a[1]);
      const voice = { phrase: p, index, of: all.length, n: voices.length, count: column.length };
      voices.push(voice);
      column.forEach((o, k) => mine.push(placeVgraph(o, voice, k, rand())));
    });
    vgraphs.push(...mine);
    phrases.push({
      i: p, label: gr.name + "′".repeat(timesBefore),
      x0: Math.min(...mine.map(g => g.x)), x1: Math.max(...mine.map(g => g.x + g.w)),
    });
  });

  // 4. The piece is as big as the grid, or as far as its vgraphs reach.
  const W = Math.max(point(grid.cols, 0)[0], ...vgraphs.map(g => g.x + g.w));
  const H = Math.max(point(0, grid.rows)[1], ...vgraphs.map(g => g.y + g.h));
  piece = { phrases, voices, vgraphs, W, H };
}
function placeVgraph(o, voice, k, rnd) {
  const g = { voice, k, obj: o.obj, c: o.c, src: o.src, layer: o.layer, top: o.top, morph: o.morph, rnd, hitAt: -99, hits: 0 };
  return setBox(g, o.a, o.b);
}
// put a vgraph between grid points a and b: its box in units, and its four corners if the grid is warped there
function setBox(g, a, b) {
  const corners = [point(a[0], a[1]), point(b[0], a[1]), point(b[0], b[1]), point(a[0], b[1])];
  const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const [tl, tr, br, bl] = corners;
  const square = tl[1] === tr[1] && br[1] === bl[1] && tl[0] === bl[0] && tr[0] === br[0];
  return Object.assign(g, { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, quad: square ? null : corners });
}

// ===== morph: a placed phrase moving between itself and its transformation =====
function morphing(it) {
  const before = objectsOf(it.phrase).map((o, k) => ({ ...o, mid: k }));
  const after = transform(before, it.steps);
  const pairs = after.map(o => [before[o.mid], o]);          // [where it starts, where it ends up]
  const kept = new Set(after.map(o => o.mid));
  for (const o of before) {
    if (kept.has(o.mid)) continue;
    const middle = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
    pairs.push([o, { ...o, a: middle, b: middle }]);       // thinned out: it shrinks to its middle
  }
  return pairs.map(([from, to]) => {
    const start = shifted(from, it.at), end = shifted(to, it.at);
    return { ...end, morph: { ...it.morph, from: start, to: end } };
  });
}
// 0 = as it is, 1 = transformed. by: "amount" (value), "knob1".."knob8", "cycle" (there and back over `beats`),
// "once" (over `beats` from play). Stopped: the amount, so the in-between state being set is what shows.
function morphAmount(m) {
  if (m.by.startsWith("knob")) return knobs[+m.by.slice(4) - 1] ?? 0;
  if (!playing || m.by === "amount") return m.value ?? 1;
  const t = clock / Math.max(0.25, m.beats || 8);
  if (m.by === "once") return clamp(t, 0, 1);
  const phase = t % 2; return phase < 1 ? phase : 2 - phase;
}
// every clock tick: put each morphing vgraph where it is now, in its color now
function updateMorphs() {
  if (!piece) return;
  for (const g of piece.vgraphs) {
    const m = g.morph; if (!m) continue;
    const t = clamp(morphAmount(m), 0, 1); if (g.mt === t) continue;
    g.mt = t;
    const lerp = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    setBox(g, lerp(m.from.a, m.to.a), lerp(m.from.b, m.to.b));
    g.rgb = mix(rgbOf(settings.palette[m.from.c] || "#808080"), rgbOf(settings.palette[m.to.c] || "#808080"), t);
    g.c = t < 0.5 ? m.from.c : m.to.c;
  }
}

// ===== a drawing read from a file: { W, H, phrases: [{ id, bars: [{ x, y, w, h, c }] }], palette, background } =====
function importShapes(found) {
  let barObj = vobjects.find(o => o.geometry === "bar");
  if (!barObj) { geometries.bar ||= GEOMETRIES.bar; vobjects.push(barObj = { id: Math.max(-1, ...vobjects.map(o => o.id)) + 1, name: "bar", geometry: "bar" }); }
  grid = { ...defaultGrid(), cols: found.W, rows: found.H };
  library = [{ id: 0, name: "canvas", items: [] }];
  for (const ph of found.phrases) {
    const i0 = Math.round(Math.min(...ph.bars.map(b => b.x))), j0 = Math.round(Math.min(...ph.bars.map(b => b.y)));
    const letter = ph.id.charAt(0).toUpperCase(), name = /[A-Z]/.test(letter) && !library.some(p => p.name === letter) ? letter : nextName();
    const p = newPhrase({ name, items: ph.bars.map(b => norm({ obj: barObj.id, a: [Math.round(b.x) - i0, Math.round(b.y) - j0], b: [Math.round(b.x + b.w) - i0, Math.round(b.y + b.h) - j0], c: b.c })) });
    library[0].items.push({ phrase: p.id, at: [i0, j0] });
  }
  editing = 0;
  settings.palette = found.palette; settings.hidden = [];
  if (found.background) settings.background = found.background;
  const recolors = conns.filter(c => c.to === "color").length;
  conns = conns.filter(c => c.to !== "color");
  return recolors;
}

// combinatorics.js: the tables that say what each vgraph is drawn as.
//
//   geometries   name → outline (geometry.js)
//   vobjects     the objects: { id, name, geometry }
//   links        which objects each vgraph is drawn with now (vIdMap, the v_id_map). Made by buildLinks from
//                each vgraph's own object, then the link rules { who, vobject, how: swap | add | remove },
//                the row, rules sent while playing, and last the edits.
//   vdata        vgraph id → fields of your own
//   edits        vgraph id → fields set from outside (s, opacity …), drawn on top of everything else
//
// Where vgraphs are and what they are drawn as stay separate, so one can change without the other.

function defaultCombinatorics() {
  return {
    geometries: { ...GEOMETRIES },
    vobjects: [{ id: 0, name: "bar", geometry: "bar" }, { id: 1, name: "ellipse", geometry: "ellipse" }, { id: 2, name: "triangle", geometry: "triangle" }],
    rules: [],
    layersHidden: [],
    vdata: {},
    shapes: {},                // geometry name → its points, when drawn (geometry.js)
  };
}
let { geometries, vobjects, rules, layersHidden, vdata, shapes } = defaultCombinatorics();
let liveRules = [];
let row = null;                // { by: "voice" | "color" | "phrase", objects: [vobject ids] }, or none
let vIdMap = [];               // [{ id, vobject, vgraph, active }]
let dataRange = {};            // field → [min, max] over all vgraphs, to turn data into 0..1

function loadCombinatorics(data = {}, keepEdits = false) {
  const d = defaultCombinatorics();
  geometries = data.geometries || d.geometries;
  vobjects = data.vobjects || d.vobjects;
  rules = data.rules || d.rules;
  layersHidden = data.layersHidden || [];
  vdata = data.vdata || {};
  shapes = data.shapes || {};
  if (!keepEdits) edits = {};
}
const combinatoricsData = () => ({ geometries, vobjects, rules, layersHidden, vdata, shapes });

// ===== vgraph_id_set: each vgraph's id and fields =====
function assignVgraphs() {
  piece.vgraphs.forEach((g, id) => {
    g.id = id;
    g.coord = [fmt(g.y), fmt(g.x)];
    g.layer ||= "canvas";
    g.visible = !layersHidden.includes(g.layer);
    g.data = vdata[id] || {};
  });
  dataRange = {};
  for (const field of dataFields()) {
    const values = piece.vgraphs.map(g => +g.data[field]).filter(Number.isFinite);
    if (values.length) dataRange[field] = [Math.min(...values), Math.max(...values)];
  }
}
const layerNames = () => [...new Set(piece.vgraphs.map(g => g.layer))];

// ===== v_id_map =====
function matches(who, g) {
  const [kind, arg] = who.split(":");
  switch (kind) {
    case "all": return true;
    case "id": return g.id === +arg;
    case "phrase": return piece.phrases[g.voice.phrase].label === arg;
    case "color": return g.c === arg;
    case "voice": return g.voice.index + 1 === +arg;
    case "layer": return g.layer === arg;
    case "object": return g.links?.some(l => l.active && String(l.vobject) === arg);
    case "every-other": return g.id % 2 === 1;
  }
  return false;
}
// the row as link rules: one swap per voice, color or phrase
function rowRules() {
  if (!row?.objects.length) return [];
  const groups = row.by === "color" ? Object.keys(settings.palette)
    : row.by === "phrase" ? piece.phrases.map(p => p.label)
    : Array.from({ length: Math.max(0, ...piece.voices.map(v => v.of)) }, (_, i) => i + 1);
  return groups.map((name, i) => ({ who: row.by + ":" + name, vobject: row.objects[i % row.objects.length], how: "swap" }));
}
function buildLinks() {
  for (const g of piece.vgraphs) g.links = vobjectById(g.obj) ? [{ vobject: g.obj, active: true }] : [];
  for (const r of [...rules, ...rowRules(), ...liveRules]) {
    for (const g of piece.vgraphs) {
      if (!matches(r.who, g)) continue;
      const link = g.links.find(l => l.vobject === r.vobject);
      if (r.how === "remove") { g.links.forEach(l => { if (r.vobject === -1 || l.vobject === r.vobject) l.active = false; }); continue; }
      if (r.how === "swap") g.links.forEach(l => l.active = false);
      if (link) link.active = true; else g.links.push({ vobject: r.vobject, active: true });
    }
  }
  for (const [id, e] of Object.entries(edits)) {            // an edit's object comes last: it wins
    const g = piece.vgraphs[+id];
    if (!g || e.object == null) continue;
    g.links.forEach(l => l.active = l.vobject === e.object);
    if (!g.links.some(l => l.active)) g.links.push({ vobject: e.object, active: true });
  }
  vIdMap = [];
  for (const g of piece.vgraphs) for (const l of g.links) vIdMap.push({ id: vIdMap.length, vobject: l.vobject, vgraph: g.id, active: l.active });
}
const vobjectById = id => vobjects.find(o => o.id === id);
const isDrawn = g => g.visible && edits[g.id]?.visible !== 0 && g.links.some(l => l.active && vobjectById(l.vobject));
const shapesOf = g => g.links.filter(l => l.active).map(l => geometries[vobjectById(l.vobject)?.geometry]).filter(Boolean);   // its paths
const objectNames = g => g.links.filter(l => l.active).map(l => vobjectById(l.vobject)?.name).filter(Boolean);

// ===== vdata_id_set =====
function dataFields() {
  const fields = [];
  for (const d of Object.values(vdata)) for (const f of Object.keys(d)) if (!fields.includes(f)) fields.push(f);
  return fields;
}
function setData(id, field, value) {   // "" removes it; numbers are kept as numbers
  const fields = { ...(vdata[id] || {}) };
  if (value === "" || value == null) delete fields[field];
  else fields[field] = Number.isFinite(+value) ? +value : String(value);
  if (Object.keys(fields).length) vdata[id] = fields; else delete vdata[id];
}
function addDataField(field) { for (const g of piece.vgraphs) if (!(field in (vdata[g.id] || {}))) setData(g.id, field, 0); }
function removeDataField(field) { for (const id of Object.keys(vdata)) setData(id, field, ""); }
// a data field as a 0..1 source: its place between the smallest and largest value of that field
function dataSource(field, g) {
  const v = +g.data?.[field], [lo, hi] = dataRange[field] || [0, 1];
  return Number.isFinite(v) ? (hi > lo ? (v - lo) / (hi - lo) : 0.5) : 0;
}

// ===== vgraph edits: fields set on single vgraphs from outside (s, opacity, hueshift, lighten, nudge), kept by id
// until unset. They change nothing that's built, so a stream of them (from Max's [line]) only redraws.
//   look, on top of what the connections made:  alpha, size, stretch multiply (1 = as it is);
//                                                hue (degrees), light (%), x, y (grid units), rotate (degrees), outline add
//   color      a palette letter or #rrggbb, in place of its own color
//   visible    0 hides it, 1 shows it again
//   object     draws it as this vobject (name or id)
//   pitch, loudness, length, pan   set its note (where the mapping runs: the studio)
//   any other field is data (vdata_id_set)
const EDIT_FIELDS = { alpha: "mul", size: "mul", stretch: "mul", hue: "add", light: "add", x: "add", y: "add", rotate: "add",
  outline: "add", color: "color", visible: "visible", object: "object", pitch: "sound", loudness: "sound", length: "sound", pan: "sound" };
const EDIT_NAMES = { opacity: "alpha", hueshift: "hue", lightness: "light" };
let edits = {};                        // vgraph id → { field: value }

// set one field of one vgraph: what kind of change it was ("look", "links", "data"), or null if it couldn't be
function setEdit(g, field, value) {
  field = EDIT_NAMES[field] || field;
  const kind = EDIT_FIELDS[field], e = edits[g.id] ||= {};
  if (!kind) { setData(g.id, field, value); return "data"; }
  if (kind === "color") {
    if (!settings.palette[value] && !/^#[0-9a-f]{6}$/i.test(value)) return null;
    e.color = value; return "look";
  }
  if (kind === "object") {
    const o = vobjects.find(x => x.name === value) || (/^\d+$/.test(value) ? vobjectById(+value) : null);
    if (!o) return null;
    e.object = o.id; return "links";
  }
  if (!Number.isFinite(+value)) return null;
  if (kind === "visible") { if (+value) delete e.visible; else e.visible = 0; return "look"; }
  e[field] = +value; return "look";
}
function unsetEdits(gs, fields) {      // fields: their names, or none for all of them
  for (const g of gs) {
    const e = edits[g.id]; if (!e) continue;
    if (fields.length) for (const f of fields) delete e[EDIT_NAMES[f] || f]; else delete edits[g.id];
    if (e && !Object.keys(e).length) delete edits[g.id];
  }
}
// its color before the connections: the edit's, or its own
function baseRgb(g) {
  const c = edits[g.id]?.color;
  return c == null ? g.rgb : rgbOf(c.startsWith("#") ? c : settings.palette[c]);
}
// a look ({ ...LOOK_REST } or what the connections made) with its edits on top
function editLook(look, g) {
  const e = edits[g.id]; if (!e) return look;
  for (const [f, v] of Object.entries(e)) {
    if (EDIT_FIELDS[f] === "mul") look[f] *= v;
    else if (EDIT_FIELDS[f] !== "add") continue;
    else if (f === "x") look.move += v;
    else if (f === "y") look.lift -= v;          // y counts down the page; lift counts up
    else look[f] += v;
  }
  return look;
}
function editSound(sound, g) {
  const e = edits[g.id]; if (!e) return sound;
  for (const f of ["pitch", "loudness", "length", "pan"]) if (e[f] != null) sound[f] = e[f];
  return sound;
}
const editWords = g => Object.entries(edits[g.id] || {}).flat();

// player.js: the clock, and playing the piece.
//
// The host calls advance(seconds) many times a second. While playing, play lines cross the piece and every
// vgraph a line reaches is hit (events "hit"). Modes: sweep (a line across: lr, rl, tb or bt), ripple (rings
// from a point), scatter (random vgraphs) and listen (only what's sent in). At the end: loop, bounce or once.
// generate() is also here: it rebuilds the vgraphs and their links after any change to the piece.

function generate() {
  buildPiece();
  recolor();
  assignVgraphs();
  buildLinks();
  curPhrase = clamp(curPhrase, 0, Math.max(0, piece.phrases.length - 1));
}

// give every vgraph its color from the palette (after the palette changes; nothing else is rebuilt)
function recolor() {
  for (const g of piece.vgraphs) {
    g.rgb = rgbOf(settings.palette[g.c] || "#808080");
    g.mt = null;                       // a morphing one works its color out again (updateMorphs)
  }
  updateMorphs();
}

// ===== what's playing =====
let playing = false;
let clock = 0;                         // beats since play
let pos = 0, sign = 1;                 // the first play line: where along its path, and which way (1 or -1)
let ripple = null;                     // ripple mode: the point the rings spread from, [x, y] (null: the middle)
let curPhrase = 0;                     // the phrase the play line is in
let scatterAcc = 0;                    // scatter mode: time saved up toward the next burst
let lit = new Map();                   // vgraphs lit on their own (scatter, hit, light) → until which beat
let active = new Set();                // vgraphs sounding now (for drawing)

// which way the play line travels: across ("x"), down ("y"), or outward ("r")
function axis() {
  if (settings.mode === "ripple") return "r";
  return settings.direction === "lr" || settings.direction === "rl" ? "x" : "y";
}
// sweep and ripple move play lines; scatter and listen only light vgraphs
const hasLine = () => settings.mode === "sweep" || settings.mode === "ripple";
const startSign = () => settings.mode === "sweep" && (settings.direction === "rl" || settings.direction === "bt") ? -1 : 1;

// where a vgraph starts and ends along the play line's path
function span(g, center = ripple) {
  const a = axis();
  if (a === "x") return [g.x, g.x + g.w];
  if (a === "y") return [g.y, g.y + g.h];
  const [cx, cy] = center || [piece.W / 2, piece.H / 2];   // ripple: its nearest and farthest distance from the center
  const dx = Math.max(g.x - cx, 0, cx - g.x - g.w), dy = Math.max(g.y - cy, 0, cy - g.y - g.h);
  const fx = Math.max(Math.abs(cx - g.x), Math.abs(cx - g.x - g.w)), fy = Math.max(Math.abs(cy - g.y), Math.abs(cy - g.y - g.h));
  return [Math.hypot(dx, dy), Math.hypot(fx, fy)];
}
// where the play line's path starts and ends
function bounds() {
  const a = axis();
  if (a === "x") return [0, piece.W];
  if (a === "y") return [0, piece.H];
  const [cx, cy] = ripple || [piece.W / 2, piece.H / 2];   // ripple: out to the farthest corner
  return [0, Math.max(Math.hypot(cx, cy), Math.hypot(piece.W - cx, cy), Math.hypot(cx, piece.H - cy), Math.hypot(piece.W - cx, piece.H - cy))];
}
function rewind() {
  const [lo, hi] = bounds();
  pos = sign > 0 ? lo : hi;
}

// ===== a vgraph plays: for `beats`; sound false means only lit =====
function hit(g, beats, sound = true) {
  g.hitAt = clock;
  g.gate = beats;                      // how long it's held (the mapping may lengthen or shorten it)
  g.hits++;
  events.emit("hit", g, beats, sound);
}
// a vgraph played on its own (scatter, hit, light): lit for `beats` as well
function strike(g, beats, sound) {
  lit.set(g, Math.max(lit.get(g) || 0, clock + beats));
  hit(g, beats, sound);
}
// every vgraph whose leading edge a play line crossed, going from `from` to `to`
function playHits(from, to, dir, center, beatPerUnit) {
  const lo = Math.min(from, to), hi = Math.max(from, to);
  for (const g of piece.vgraphs) {
    if (!isDrawn(g) || g.w < 0.05 || g.h < 0.05) continue;   // only drawn vgraphs play (not one morphed away)
    const [start, end] = span(g, center), edge = dir > 0 ? start : end;
    const crossed = dir > 0 ? (edge >= lo && edge < hi) : (edge > lo && edge <= hi);
    if (crossed) hit(g, (end - start) * beatPerUnit);
  }
}

// ===== more play lines: each follows the first one's path, settings.lineGap beats later (a canon) =====
let past = [];                         // the first line's recent path: { t, pos, sign, center }
let echoes = [];                       // where each following line is now (an entry of `past`, or null)
function moveEchoes(beatPerUnit) {
  const n = settings.lines - 1;
  past.push({ t: clock, pos, sign, center: ripple });
  while (past.length > 2 && past[1].t < clock - n * settings.lineGap - 1) past.shift();
  for (let m = 1; m <= n; m++) {
    const t = clock - m * settings.lineGap, was = echoes[m - 1];
    if (t < 0 || !past.length || past[0].t > t) { echoes[m - 1] = null; continue; }
    let lo = 0, hi = past.length - 1;                      // find the last moment at or before t
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (past[mid].t <= t) lo = mid; else hi = mid - 1;
    }
    const now = past[lo];
    const moved = was && was.center === now.center && Math.abs(now.pos - was.pos) < 3;   // not a jump or a loop
    if (moved) playHits(was.pos, now.pos, now.sign, now.center, beatPerUnit);
    echoes[m - 1] = now;
  }
  echoes.length = Math.max(0, n);
}
// every play line now
const playLines = () => [{ pos, center: ripple }, ...echoes.filter(Boolean)];

// ===== phrases =====
const phraseAt = x => piece.phrases.findIndex(ph => x >= ph.x0 && x <= ph.x1 + 1);
function enterPhrase(i) {
  if (i === curPhrase) return;
  curPhrase = i;
  events.emit("phrase", i);
}
// send the play line to phrase i
function goTo(i) {
  const ph = piece.phrases[i];
  if (!ph) return;
  if (settings.mode === "ripple") { ripple = [(ph.x0 + ph.x1) / 2, piece.H / 2]; pos = 0; sign = 1; }
  else if (axis() === "x") pos = sign > 0 ? ph.x0 : ph.x1;
  scatterAcc = 0;
  enterPhrase(i);
}

// ===== the clock =====
// Move on by `seconds` of real time (at most 0.1 at once, so a stall doesn't jump).
function advance(seconds) {
  if (!playing) return;
  const beats = Math.min(0.1, seconds) * settings.tempo / 60, before = clock;
  clock += beats;
  runSequence(before, clock);
  if (!playing) return;                                    // the sequence may have stopped it
  updateMorphs();
  if (settings.mode === "scatter") scatter(beats);
  else if (hasLine()) moveLine(beats);
  findActive();
}
// sweep and ripple: move the first line, play what it crosses, and deal with the end of its path
function moveLine(beats) {
  const prev = pos, beatPerUnit = 1 / settings.speed;
  pos += sign * beats * settings.speed;
  playHits(prev, pos, sign, ripple, beatPerUnit);
  if (settings.mode === "sweep" && axis() === "x") {
    const at = phraseAt(pos);
    if (at >= 0) enterPhrase(at);
  }
  const [lo, hi] = bounds();
  if (pos > hi || pos < lo) {
    if (settings.ending === "bounce") { sign = -sign; pos = clamp(pos, lo, hi); }
    else if (settings.ending === "loop") rewind();
    else return stop();
    events.emit("loop");
  }
  if (settings.lines > 1) moveEchoes(beatPerUnit);
}
// scatter: every half unit of time, one to three random vgraphs of the current phrase; now and then, the next phrase
function scatter(beats) {
  scatterAcc += beats * settings.speed;
  const pool = piece.vgraphs.filter(g => g.voice.phrase === curPhrase && isDrawn(g));
  while (scatterAcc >= 0.5 && pool.length) {
    scatterAcc -= 0.5;
    const count = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < count; i++) strike(pool[Math.floor(Math.random() * pool.length)], 1, true);
    if (Math.random() < 0.06) {
      enterPhrase((curPhrase + 1) % piece.phrases.length);
      if (curPhrase === 0) events.emit("loop");
      return;
    }
  }
}
// which vgraphs are sounding now: lit and not yet over, or under a play line
function findActive() {
  active = new Set();
  for (const [g, until] of lit) {
    if (until > clock) active.add(g); else lit.delete(g);
  }
  if (!hasLine()) return;
  for (const line of playLines()) {
    for (const g of piece.vgraphs) {
      const [start, end] = span(g, line.center);
      if (isDrawn(g) && line.pos >= start && line.pos < end) active.add(g);
    }
  }
}

function play() {
  playing = true;
  clock = 0; sign = startSign(); curPhrase = 0; ripple = null;
  past = []; echoes = []; lit.clear();
  for (const g of piece.vgraphs) { g.hitAt = -99; g.hits = 0; g.gate = null; }
  liveRules = []; row = null; buildLinks();
  rewind();
  events.emit("transport");
  runSequence(-1, 0);                                      // what the sequence does at beat 0
}
// What's playing now, for a display that follows the engine (the studio inside Max):
//   playing (0|1), clock, pos, sign, phrase, ripple x, ripple y (-1: none), then the ids lit now
const nowMessage = () => [playing ? 1 : 0, fmt(clock), fmt(pos), sign, curPhrase,
  ripple ? fmt(ripple[0]) : -1, ripple ? fmt(ripple[1]) : -1, ...[...active].map(g => g.id)];
function stop() {
  playing = false;
  clock = 0;
  past = []; echoes = []; lit.clear(); active.clear();
  liveRules = []; row = null; buildLinks();
  events.emit("transport");
}

// Send the play line somewhere: x, y in units (a click on the drawing). Starts playing if stopped.
function jumpTo(x, y) {
  if (!playing) play();
  if (settings.mode === "ripple") { ripple = [x, y]; pos = 0; sign = 1; return; }
  const i = phraseAt(x);
  if (!hasLine()) { if (i >= 0) goTo(i); return; }
  pos = axis() === "x" ? clamp(x, 0, piece.W) : clamp(y, 0, piece.H);
  if (i >= 0) enterPhrase(i);
}
function jumpToPhrase(i) {
  if (!playing) play();
  goTo(i);
}

// commands.js: the messages the engine understands, the sequence, and what it sends out.
//
// command("swap", "phrase:A", "ellipse") runs one message; COMMANDS lists them all. Max sends them, the
// sequence sends them on set beats, and the tests send them. Most start with which vgraphs they mean ("who"):
// all, every-other, id:12, phrase:A, color:W, voice:2, layer:A or object:1 (hit, light, s …: plain ids too).
// The end of the file turns the tables into lines of text (dump) and reads those lines back (vgraph, import).

function setKnob(i, v) {
  if (i < 0 || i > 7) return;
  knobs[i] = clamp(v, 0, 1);
  events.emit("changed", "knobs");
}
// Only the listen channel counts (16 by default): the engine sends on 1–15, so its own notes coming back are ignored.
const listening = ch => !settings.listenCh || !ch || ch === settings.listenCh;
// a note in. settings.notesIn: "jump" (to phrase pitch % phrases), "light" (the vgraphs that would play this pitch
// light up: mapping.js), or "input" (only kept, as a source for connections). events: notein
function incomingNote(pitch, vel, ch) {
  if (!listening(ch)) return;
  noteIn.pitch = pitch; noteIn.vel = vel > 0 ? vel : 0;
  events.emit("notein", pitch, noteIn.vel);
  if (!(vel > 0) || settings.notesIn !== "jump" || !piece.phrases.length) return;
  const i = pitch % piece.phrases.length;
  jumpToPhrase(i); events.emit("log", `← note ${pitch}: jump to ${piece.phrases[i].label}`);
}
// controllers knobCC … knobCC+7 move knobs 1–8
function incomingCC(num, val, ch) {
  if (!listening(ch)) return;
  const i = num - settings.knobCC;
  if (i >= 0 && i < 8) { setKnob(i, val / 127); events.emit("log", `← cc${num} = ${val}: knob ${i + 1}`); }
}
function incomingSet(key, value) {     // any plain setting: numbers, on/off (1/0) or words
  if (!(key in settings) || typeof settings[key] === "object") return events.emit("log", `← set ${key}: no such setting`);
  settings[key] = typeof settings[key] === "number" ? +value : typeof settings[key] === "boolean" ? !!+value : String(value);
  events.emit("changed", "settings");
}

// ===== the commands =====
const COMMANDS = {
  play: () => { if (!playing) play(); },
  stop: () => { if (playing) stop(); },
  knob: (n, v) => setKnob(+n - 1, +v),                          // knob 1 0.5 (knobs 1–8, 0…1)
  note: (p, v, ch) => incomingNote(+p, +v, +ch),                // note 60 100 16  (Max [notein]: pitch velocity channel)
  cc: (v, n, ch) => incomingCC(+n, +v, +ch),                    // cc 64 1 16      (Max [ctlin]: value number channel)
  set: (key, ...v) => incomingSet(key, v.join(" ")),            // set tempo 120
  jump: p => {                                                  // jump A′ | jump 2 (phrase number from 1)
    const i = piece.phrases.findIndex(x => x.label === String(p));
    jumpToPhrase(i >= 0 ? i : +p - 1);
  },
  swap: (who, ...name) => objectRule(who, name, "swap"),        // swap phrase:B ellipse   draw them as this instead
  add: (who, ...name) => objectRule(who, name, "add"),          // add all triangle        draw this too
  hide: who => { liveRules.push({ who: String(who), vobject: -1, how: "remove" }); buildLinks(); },
  show: who => { liveRules = liveRules.filter(r => !(r.how === "remove" && r.who === String(who))); buildLinks(); },
  reset: () => { liveRules = []; row = null; buildLinks(); },   // undo every swap, add, hide and row since play
  // the row: objects dealt out to the voices (or colors, or phrases), then moved on or reversed
  //   row voice bar ellipse triangle | row color … | row phrase … | row next | row reverse | row clear
  row: (first, ...names) => {
    if (first === "next") row?.objects.push(row.objects.shift());
    else if (first === "reverse") row?.objects.reverse();
    else if (first === "clear") row = null;
    else if (["voice", "color", "phrase"].includes(first)) {
      const objects = names.map(name => vobjects.find(o => o.name === name)?.id).filter(id => id != null);
      if (objects.length !== names.length) return events.emit("log", `row: no object called ${names.filter(n => !vobjects.some(o => o.name === n)).join(", ")}`);
      row = { by: first, objects };
    } else return events.emit("log", "row: voice, color or phrase, then objects; or next, reverse, clear");
    buildLinks();
  },
  // lay a phrase out in its forms:  forms A P R I RI
  forms: (name, ...forms) => {
    const p = library.find(x => x.name === name && x.id !== 0);
    if (!p) return events.emit("log", `forms: no phrase called ${name}`);
    forms = forms.map(f => f.toUpperCase()).filter(f => FORMS[f]);
    layOutForms(p.id, forms.length ? forms : Object.keys(FORMS));
    generate(); events.emit("changed", "all");
  },
  color: (letter, hex) => {                                     // color W #ff00ff
    if (!settings.palette[letter] || !/^#[0-9a-f]{6}$/i.test(hex)) return;
    settings.palette[letter] = hex;
    recolor(); events.emit("changed", "palette");
  },
  rotate: () => {                                               // each palette color moves on to the next letter
    const letters = Object.keys(settings.palette), colors = letters.map(k => settings.palette[k]);
    colors.unshift(colors.pop());
    letters.forEach((k, i) => settings.palette[k] = colors[i]);
    recolor(); events.emit("changed", "palette");
  },
  background: hex => { if (/^#[0-9a-f]{6}$/i.test(hex)) { settings.background = hex; events.emit("changed", "settings"); } },
  scale: (...words) => {                                        // scale dorian | scale dorian D | scale 0 3 7 (notes)
    const names = NOTE_NAMES.map(n => n.replace("♯", "#").replace("♭", "b")), last = String(words[words.length - 1]);
    if (words.every(w => /^\d+$/.test(w))) settings.notes = [...new Set(words.map(w => +w % 12))].sort((a, b) => a - b);
    else {
      const root = names.indexOf(last), name = (root >= 0 ? words.slice(0, -1) : words).join(" ");
      if (root >= 0) settings.root = root;
      if (SCALES[name]) settings.notes = scaleFrom(name, settings.root);
    }
    events.emit("changed", "settings");
  },
  // a vgraph's fields (combinatorics.js: EDIT_FIELDS):  s 12 alpha 0.5 | s phrase:A color R hue 30 | s 3 7 x 1 y -1
  // Which vgraphs first (ids and who words; none: all), then field-value pairs: as many as you like, a whole row at once.
  s: (...words) => {
    const [who, pairs] = whoWords(words);
    if (!pairs.length || pairs.length % 2) return events.emit("log", "s: which vgraphs, then field value pairs (s 12 alpha 0.5)");
    const fields = [];
    for (let k = 0; k < pairs.length; k += 2) fields.push([pairs[k], pairs[k + 1]]);
    editVgraphs(who, fields);
  },
  // the same, one field, the vgraphs optional:  opacity 0.5 | opacity phrase:A 0.5 | hueshift 30 | lighten 10 | nudge 3 1 0
  opacity: (...w) => shorthand(w, 1, ([v]) => [["alpha", v]]),
  hueshift: (...w) => shorthand(w, 1, ([v]) => [["hue", v]]),
  lighten: (...w) => shorthand(w, 1, ([v]) => [["light", v]]),
  nudge: (...w) => shorthand(w, 2, ([x, y]) => [["x", x], ["y", y]]),
  unset: (...words) => {                                        // unset | unset phrase:A | unset 12 alpha color
    const [who, fields] = whoWords(words);
    if (!who.length && !fields.length) edits = {}; else unsetEdits(chosen(who), fields);
    buildLinks(); assignVgraphs(); events.emit("changed", "edits");
  },
  data: (id, field, ...v) => { setData(+id, String(field), v.join(" ")); assignVgraphs(); events.emit("changed", "data"); },   // data 12 note 64
  hit: (...words) => perform(words, true),                      // hit 3 7 12 | hit phrase:B for 4
  light: (...words) => perform(words, false),                   // the same, without sound
  // the tables, out a line each (dump | dump vgraph | dump vobject | dump link | dump vdata | dump geometry)
  dump: which => tableMessages(which).forEach(words => events.emit("out", words)),
  // a vgraph from a row, as dump writes it (below): vgraph phrase A coord 4 2 size 3 1 color W object ellipse
  vgraph: (...words) => {
    const row = parseVgraphRow(words);
    if (!row) return events.emit("log", "vgraph: phrase <A> coord <row> <column> size <w> <h> [color <letter>] [object <name>] …");
    addVgraphs([row]);
  },
  vgraphs: what => {                                            // vgraphs clear: no vgraphs, to build up again
    if (what !== "clear") return events.emit("log", "vgraphs clear");
    clearVgraphs(); generate(); events.emit("changed", "all");
  },
  seq: (beat, ...cmd) => {                                      // seq clear | seq <beat> <command …>
    if (beat === "clear") sequence = [];
    else sequence.push({ beat: +beat, cmd: cmd.join(" ") });
    sequence.sort((p, q) => p.beat - q.beat); events.emit("changed", "sequence");
  },
};
// Which vgraphs, at the start of a message: ids (3 7 12) and who words (all, every-other, phrase:A …). → [who, the rest]
function whoWords(words) {
  let k = 0;
  while (k < words.length && (/^\d+$/.test(words[k]) || words[k].includes(":") || words[k] === "all" || words[k] === "every-other")) k++;
  return [words.slice(0, k), words.slice(k)];
}
function chosen(who) {                 // no words: all of them
  if (!who.length) return piece.vgraphs;
  const ids = new Set(who.filter(w => /^\d+$/.test(w)).map(Number)), groups = who.filter(w => !/^\d+$/.test(w));
  return piece.vgraphs.filter(g => ids.has(g.id) || groups.some(group => matches(group, g)));
}
function shorthand(words, n, toFields) {
  if (words.length < n) return events.emit("log", "needs " + n + " value" + (n > 1 ? "s" : ""));
  editVgraphs(words.slice(0, -n), toFields(words.slice(-n)));
}
// set fields on vgraphs; only what changed is redone (a look only redraws)
function editVgraphs(who, fields) {
  const gs = chosen(who);
  if (!gs.length) return events.emit("log", `no vgraphs: ${who.join(" ")}`);
  const kinds = new Set();
  for (const [field, value] of fields) {
    const results = gs.map(g => setEdit(g, field, value));
    if (results.includes(null)) events.emit("log", `can't set ${field} to ${value}`);
    results.forEach(r => r && kinds.add(r));
  }
  for (const id of Object.keys(edits)) if (!Object.keys(edits[id]).length) delete edits[id];
  if (kinds.has("links")) buildLinks();
  if (kinds.has("data")) assignVgraphs();
  events.emit("changed", kinds.has("data") ? "data" : "edits");
}
// hit / light: vgraphs by id or who word, lit for 1 beat (or "for <beats>"). Stopped in listen mode, it starts playing.
function perform(words, sound) {
  words = words.map(String);
  const k = words.indexOf("for"), beats = k >= 0 ? +words[k + 1] || 1 : 1, who = k >= 0 ? words.slice(0, k) : words;
  if (!playing && settings.mode === "listen") play();
  if (who.length) for (const g of chosen(who)) if (isDrawn(g)) strike(g, beats, sound);
}
function objectRule(who, name, how) {
  const o = vobjects.find(x => x.name === name.join(" "));
  if (!o) return events.emit("log", `no object called ${name.join(" ")}`);
  liveRules.push({ who: String(who), vobject: o.id, how }); buildLinks();
}
// run one command: command("hit", "3", "7")
function command(cmd, ...args) {
  const f = COMMANDS[cmd];
  if (!f) return events.emit("log", `← ${cmd}: not understood`);
  args = args.map(String);
  f(...args);
  events.emit("command", cmd, args);
}

// ===== the sequence: [{ beat, cmd }] on the play clock, repeating every settings.seqRepeat beats (0: once) =====
function runSequence(from, to) {
  const L = settings.seqRepeat;
  for (const e of sequence) {
    if (L > 0) { if (e.beat >= L) continue; const k = Math.floor((to - e.beat) / L); if (k < 0 || e.beat + k * L <= from) continue; }
    else if (!(e.beat > from && e.beat <= to)) continue;
    const [cmd, ...args] = e.cmd.split(/\s+/);
    if (cmd !== "seq") command(cmd, ...args);
  }
}
// as text, one "<beat> <command>" a line
const sequenceText = () => sequence.map(e => `${e.beat} ${e.cmd}`).join("\n");
function readSequence(text) {
  sequence = text.split("\n").map(l => l.trim().match(/^(-?[\d.]+)\s+(.+)$/)).filter(Boolean).map(m => ({ beat: +m[1], cmd: m[2] }))
    .sort((p, q) => p.beat - q.beat);
}

// ===== going out =====
// A vgraph's values as it plays: id, x, y, width, height, hue, saturation, lightness, beats.
// x and y: where its middle is, 0..1 across and down the piece. Width and height in grid units. Color 0..1.
// Its edits count (moved, recolored, hue shifted …); the connections don't (they're the studio's).
function valuesOf(g, beats) {
  const look = editLook({ ...LOOK_REST }, g), [h, s, l] = hsl(toHex(baseRgb(g)));
  return [g.id, fmt((g.x + g.w / 2 + look.move) / piece.W), fmt((g.y + g.h / 2 - look.lift) / piece.H), fmt(g.w), fmt(g.h),
    fmt(((h + look.hue) % 360 + 360) % 360 / 360), fmt(s / 100), fmt(clamp(l + look.light, 0, 100) / 100), fmt(beats)];
}
// The tables, a line each:
//   table geometry <name> <path>
//   table vobject <id> <name> <geometry>
//   table vgraph <id> phrase <A> voice <n> place <n> coord <i> <j> size <w> <h> layer <A> color <letter>
//                     visible <0|1> object <names> [edits <field> <value> …]
//   table link <id> <vobject> <vgraph> <active 0|1>
//   table vdata <vgraph id> <field> <value> …
function tableMessages(which) {
  const tables = {
    geometry: () => Object.entries(geometries).map(([name, d]) => ["table", "geometry", name, d]),
    vobject: () => vobjects.map(o => ["table", "vobject", o.id, o.name, o.geometry]),
    vgraph: () => piece.vgraphs.map(g => ["table", "vgraph", g.id, "phrase", piece.phrases[g.voice.phrase].label,
      "voice", g.voice.index + 1, "place", g.k + 1, "coord", ...g.coord, "size", fmt(g.w), fmt(g.h), "layer", g.layer,
      "color", g.c, "visible", isDrawn(g) ? 1 : 0, "object", objectNames(g).join("+") || "none",
      ...(edits[g.id] ? ["edits", ...editWords(g)] : [])]),
    link: () => vIdMap.map(l => ["table", "link", l.id, l.vobject, l.vgraph, l.active ? 1 : 0]),
    vdata: () => Object.entries(vdata).map(([id, fields]) => ["table", "vdata", +id, ...Object.entries(fields).flat()]),
  };
  if (which && !tables[which]) { events.emit("log", `dump: ${Object.keys(tables).join(", ")}`); return []; }
  return (which ? [which] : Object.keys(tables)).flatMap(name => tables[name]());
}
// ===== vgraphs from rows: dump's own lines, read back, so a table someone writes (or a dump they edit) makes a piece =====
//   vgraph [<id>] phrase <A> coord <row> <column> size <w> <h> [color <letter>] [object <name>] [visible 0|1] [edits <field> <value> …]
// "table vgraph" in front is fine; voice, place and layer are skipped (they're worked out again). Each row becomes an
// object in phrase <A> (made if missing, and placed on the canvas at 0 0 if it isn't there), between the grid points
// nearest its corners. The ids are the engine's: numbered again, left to right.
const ROW_WORDS = { phrase: 1, voice: 1, place: 1, coord: 2, size: 2, layer: 1, color: 1, visible: 1, object: 1 };
function parseVgraphRow(words) {
  words = words.map(String).filter(w => w !== "");
  if (words[0] === "table") words = words.slice(1);
  if (words[0] === "vgraph") words = words.slice(1);
  if (/^-?\d+,?$/.test(words[0] ?? "")) words = words.slice(1);      // its id, or a [coll] index
  const row = { edits: [] };
  for (let k = 0; k < words.length;) {
    if (words[k] === "edits") { for (k++; k + 1 < words.length; k += 2) row.edits.push([words[k], words[k + 1]]); break; }
    const n = ROW_WORDS[words[k]];
    if (!n || k + n >= words.length) return null;
    row[words[k]] = n === 1 ? words[k + 1] : [+words[k + 1], +words[k + 2]];
    k += n + 1;
  }
  return row.coord?.every(Number.isFinite) && row.size?.every(Number.isFinite) ? row : null;
}
// the grid point nearest a position in units (along one side of the grid, unwarped)
function gridIndex(at, v) {
  const n = at.length - 1, step = k => (at[k + 1] - at[k]) || 1;
  if (v >= at[n]) return n + Math.round((v - at[n]) / step(n - 1));
  if (v <= at[0]) return Math.round((v - at[0]) / step(0));
  let i = 0;
  while (at[i + 1] < v) i++;
  return v - at[i] <= at[i + 1] - v ? i : i + 1;
}
// start again with no shapes: no phrases, no edits (the vocabulary, settings and connections stay)
function clearVgraphs() {
  library = [{ id: 0, name: "canvas", items: [] }];
  editing = 0; edits = {}; vdata = {};
}
function addVgraphs(rows) {
  layoutGrid();
  const root = editRoot(), added = [];
  for (const row of rows) {
    const name = String(row.phrase ?? "·").replace(/′/g, "");
    let host = root, at = [0, 0];
    if (name !== "·" && name !== root.name) {
      host = library.find(p => p.name === name && p.id !== 0) || newPhrase({ name });
      let place = root.items.find(it => it.phrase === host.id);
      if (!place) root.items.push(place = { phrase: host.id, at: [0, 0], steps: [] });
      at = place.at;
    }
    const [y, x] = row.coord, [w, h] = row.size;
    const a = [gridIndex(gridX, x), gridIndex(gridY, y)], b = [gridIndex(gridX, x + w), gridIndex(gridY, y + h)];
    const o = vobjects.find(v => v.name === String(row.object ?? "").split("+")[0]) || vobjects[0];
    if (row.object != null && o?.name !== String(row.object).split("+")[0]) events.emit("log", `vgraph: no object ${row.object}`);
    if (row.color != null && !settings.palette[row.color]) events.emit("log", `vgraph: no color ${row.color}`);
    const item = norm({ obj: o?.id ?? 0, a: [a[0] - at[0], a[1] - at[1]], b: [b[0] - at[0], b[1] - at[1]],
      c: settings.palette[row.color] ? row.color : Object.keys(settings.palette)[0] });
    host.items.push(item);
    grid.cols = Math.max(grid.cols, b[0]); grid.rows = Math.max(grid.rows, b[1]);
    added.push([item, row]);
  }
  generate();
  for (const [item, row] of added) {                         // its edits, on the vgraph it became
    const g = piece.vgraphs.find(v => v.src === item);
    if (!g) continue;
    for (const [f, v] of [...row.edits, ...(row.visible === "0" ? [["visible", 0]] : [])]) setEdit(g, f, v);
  }
  buildLinks(); assignVgraphs();
  events.emit("changed", "all");
}
// a whole table as text, a row a line: dump's lines, or a [coll] file ("12, phrase A …;"). Replaces the piece.
function importVgraphText(text) {
  const rows = [];
  text.split(/\r?\n/).forEach((line, n) => {
    line = line.trim().replace(/;$/, "").replace(/^(-?\d+),/, "$1");
    if (!line || line.startsWith("#")) return;
    const row = parseVgraphRow(line.split(/\s+/));
    if (row) rows.push(row); else events.emit("log", `import: line ${n + 1} isn't a vgraph row`);
  });
  if (!rows.length) return 0;
  clearVgraphs(); addVgraphs(rows);
  return rows.length;
}
// the vgraph table as a [coll] file: "<id>, phrase A … ;" a line
const vgraphText = () => tableMessages("vgraph").map(w => `${w[2]}, ${w.slice(3).join(" ")};`).join("\n") + "\n";

// phrase <label>: the play line entered a phrase
const phraseMessage = i => ["phrase", piece.phrases[i]?.label ?? ""];

// draw.js: what the picture looks like, as a list any renderer can trace.
//
// drawList(width, height) gives the background color, where the piece sits, and every vgraph as pixel steps
// (M move, L line, C curve, Z close) with its color. Max's [v8ui] traces them (max_host.js: paint). The studio
// draws with its own code (ui.js: draw), using the canvas's own paths and transforms; both use evaluate() for the look.

function appearance(g) {
  if (typeof evaluate === "function") {
    const r = evaluate(g);
    return { rgb: r.rgb, ...r.look };
  }
  return { rgb: baseRgb(g), ...editLook({ ...LOOK_REST, alpha: playing && !active.has(g) ? 0.45 : 1 }, g) };
}

function drawList(width, height) {
  const u = Math.min(width / piece.W, height / piece.H);                 // pixels per grid unit
  const ox = (width - piece.W * u) / 2, oy = (height - piece.H * u) / 2; // centered
  const shapes = [];
  for (const g of piece.vgraphs) {
    if (!isDrawn(g)) continue;
    const look = appearance(g);
    if (look.alpha <= 0.003 || settings.hidden.includes(g.c)) continue;
    const [h, s, l] = hsl(toHex(look.rgb));
    const rgb = rgbOfHsl(((h + look.hue) % 360 + 360) % 360, s, clamp(l + look.light, 0, 100));
    const rgba = [...rgb.map(v => v / 255), clamp(look.alpha, 0, 1)];
    const place = placer(g, look, u, ox, oy);
    for (const d of shapesOf(g)) {
      const steps = traceOf(d).map(([kind, ...points]) => [kind, ...points.map(place)]);
      shapes.push({ id: g.id, rgba, steps });
    }
  }
  return { background: rgbOf(settings.background), frame: [ox, oy, piece.W * u, piece.H * u], shapes };
}

// A point of the 1 × 1 box → pixels: onto the vgraph's box (or its four warped corners), then its look (stretched
// and sized about its middle, turned, lifted, moved), then into the picture.
function placer(g, look, u, ox, oy) {
  const cx = g.x + g.w / 2, cy = g.y + g.h / 2, turn = look.rotate * Math.PI / 180;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  return ([s, t]) => {
    let x = g.x + s * g.w, y = g.y + t * g.h;
    if (g.quad) {                                   // warped: between its four corners
      const [p0, p1, p2, p3] = g.quad;
      x = (1 - s) * (1 - t) * p0[0] + s * (1 - t) * p1[0] + s * t * p2[0] + (1 - s) * t * p3[0];
      y = (1 - s) * (1 - t) * p0[1] + s * (1 - t) * p1[1] + s * t * p2[1] + (1 - s) * t * p3[1];
    }
    const dx = (x - cx) * look.stretch, dy = (y - cy) * look.size;
    return [ox + (cx + look.move + dx * cos - dy * sin) * u, oy + (cy - look.lift + dx * sin + dy * cos) * u];
  };
}

// which vgraph is at pixel x, y (the top one), or null: for clicking on the drawing
function vgraphAt(x, y, width, height) {
  const u = Math.min(width / piece.W, height / piece.H), ox = (width - piece.W * u) / 2, oy = (height - piece.H * u) / 2;
  const gx = (x - ox) / u, gy = (y - oy) / u;
  return [...piece.vgraphs].reverse().find(g => isDrawn(g) && gx >= g.x && gx <= g.x + g.w && gy >= g.y && gy <= g.y + g.h) || null;
}

// examples.js: the built-in pieces ("example piece" in Max, New in the studio).

const EXAMPLES = {
  one: { name: "one rectangle", library: () => [{ id: 0, name: "canvas", items: [{ obj: 0, a: [16, 10], b: [23, 12], c: "W" }] }] },
  steps: { name: "a phrase, transformed step by step", library: defaultLibrary },
  morph: { name: "a phrase morphing into its mirror", library: () => {
    const l = defaultLibrary();
    l[0].items = [{ phrase: 1, at: [6, 5], steps: [] },
      { phrase: 1, at: [24, 5], steps: [{ kind: "mirror" }, { kind: "recolor", from: "W", to: "Y" }], morph: { by: "cycle", beats: 8, value: 1 } }];
    return l;
  } },
  piece: { name: "a piece: one phrase, four ways", project: () => onePhraseFourWays() },
};

// ---- an example piece: one phrase (a melody over a bass line) placed four times, each a transformation of it ----
// The four forms: A as drawn (P), A′ its retrograde (R), A″ its inversion (I: the bass on top) drawn as lenses,
// A‴ its retrograde inversion (RI), morphing to and fro. Pitch is height on the page, time is left to right. The scale moves through four keys, one
// per placement. A sequence over four times round passes the colors to the next voice each time, brings in canon
// lines, and deals a row of objects out to the colors, moving it on and reversing it.
function onePhraseFourWays() {
  const bar = (i0, j0, i1, j1, c) => ({ obj: 0, a: [i0, j0], b: [i1, j1], c });
  const d = defaultProject(), key = (name, root, beats) => ({ name, root, notes: scaleFrom(name, root), beats });
  const lens = [[[0, 0.5, 0], [0.5, -0.15, 1], [1, 0.5, 0], [0.5, 1.15, 1]]];
  const ring = SHAPE_PRESETS.ring(), arch = SHAPE_PRESETS.arch();
  const shapes = { lens, ring, arch };
  return {
    settings: { ...d.settings, background: "#1f2c6e", palette: { W: "#f3ead8", B: "#0d0d12", R: "#e2401c", Y: "#f2b632" },
      tempo: 96, lines: 1, lineGap: 4, ending: "loop", notes: scaleFrom("dorian", 2), scale: "dorian", root: 2,
      changes: [key("dorian", 2, 14), key("lydian", 10, 13), key("mixolydian", 7, 13), key("harmonic minor", 9, 14)],
      seqRepeat: 216, channelBy: "voice" },
    envs: d.envs,
    conns: [
      conn({ to: "pitch", from: "height", lo: 43, hi: 84, flip: true }),
      conn({ to: "loudness", from: "bright", lo: 78, hi: 112 }),
      conn({ to: "length", from: "width", lo: 0.45, hi: 1 }),
      conn({ to: "pan", from: "time", lo: -0.6, hi: 0.6 }),
      conn({ to: "cutoff", from: "one", lo: 700, hi: 6500, env: 2, curve: "in" }),
      conn({ to: "echo", from: "phrase", lo: 0.05, hi: 0.45 }),
      conn({ to: "alpha", from: "one", lo: 0.35, hi: 1, env: 1 }),
      conn({ to: "size", from: "one", lo: 1, hi: 1.6, env: 2, curve: "in" }),
      conn({ to: "lift", from: "random", lo: 0, hi: 0.5, env: 2, curve: "in" }),
      conn({ to: "rotate", from: "count", lo: 0, hi: 12 }),
    ],
    channels: [
      { who: "color:B", ch: 2, program: 33 },
      { who: "color:W", ch: 3, program: 12 },
      { who: "color:R", ch: 4, program: 74 },
      { who: "color:Y", ch: 5, program: 47 },
    ],
    sequence: [
      { beat: 0, cmd: "reset" }, { beat: 0, cmd: "set lines 1" },
      ...Object.entries({ W: "#f3ead8", B: "#0d0d12", R: "#e2401c", Y: "#f2b632" }).map(([k, v]) => ({ beat: 0, cmd: `color ${k} ${v}` })),
      { beat: 54, cmd: "rotate" }, { beat: 54, cmd: "set lines 2" }, { beat: 54, cmd: "set lineGap 4" },
      { beat: 108, cmd: "rotate" }, { beat: 108, cmd: "row color bar ring lens arch" },
      { beat: 135, cmd: "row next" },
      { beat: 162, cmd: "rotate" }, { beat: 162, cmd: "set lines 3" }, { beat: 162, cmd: "set lineGap 2" }, { beat: 162, cmd: "row next" },
      { beat: 189, cmd: "row reverse" },
    ],
    grid: { ...defaultGrid(), cols: 54, rows: 24, show: false },
    library: [
      { id: 0, name: "canvas", items: [
        { phrase: 1, at: [2, 6], steps: [] },
        { phrase: 1, at: [15, 6], steps: [{ kind: "mirror" }] },
        { phrase: 1, at: [28, 6], steps: [{ kind: "flip" }, { kind: "swap", from: 0, to: 3 }] },
        { phrase: 1, at: [41, 6], steps: [{ kind: "mirror" }, { kind: "flip" }, { kind: "recolor", from: "R", to: "Y" }], morph: { by: "cycle", beats: 16, value: 1 } },
      ] },
      { id: 1, name: "A", items: [
        bar(0, 7, 2, 8, "W"), bar(2, 5, 3, 6, "W"), bar(3, 3, 4, 4, "Y"), bar(4, 1, 6, 2, "R"),
        bar(6, 4, 7, 5, "W"), bar(7, 6, 8, 7, "Y"), bar(8, 8, 11, 9, "W"),
        bar(0, 12, 4, 13, "B"), bar(4, 10, 8, 11, "B"), bar(8, 12, 11, 13, "B"),
      ] },
    ],
    combinatorics: {
      geometries: { ...GEOMETRIES, lens: pathFromParts(lens), ring: pathFromParts(ring), arch: pathFromParts(arch) },
      vobjects: [{ id: 0, name: "bar", geometry: "bar" }, { id: 1, name: "ellipse", geometry: "ellipse" }, { id: 2, name: "triangle", geometry: "triangle" },
        { id: 3, name: "lens", geometry: "lens" }, { id: 4, name: "ring", geometry: "ring" }, { id: 5, name: "arch", geometry: "arch" }],
      rules: [], layersHidden: [], vdata: {}, shapes,
    },
  };
}

// load one of the EXAMPLES by its key ("piece", "steps" …) and build it
function loadExample(key) {
  const ex = EXAMPLES[key]; if (!ex) return false;
  loadProject(ex.project ? ex.project() : { library: ex.library() });
  generate(); return true;
}

// mapping.js: how a vgraph's look becomes sound (the Connect tab).
//
// Each connection moves a target (pitch, size …) from a source (height, color …). Envelopes shape them over each
// note, pitches are fitted to the scale, and a color's hue, saturation and lightness give the note's tone.
// Every hit becomes a "note" event. The studio and Max both load this file; the engine also runs without it,
// sending only the plain values, which is how the tests check the core on its own.

function lettersIn(text) {
  const letters = String(text || "").toUpperCase().split(/[\s,]+/).filter(c => settings.palette[c]);
  return letters.length ? letters : [Object.keys(settings.palette)[0]];
}
function gradient(letters, t, blend) {   // blend: smoothly through the colors; "steps": pick one
  const cs = letters.map(k => rgbOf(settings.palette[k])), n = cs.length;
  if (n === 1) return cs[0];
  if (blend === "steps") return cs[Math.min(n - 1, Math.floor(clamp(t, 0, 1) * n))];
  const x = clamp(t, 0, 1) * (n - 1), i = Math.min(n - 2, Math.floor(x));
  return mix(cs[i], cs[i + 1], x - i);
}
// the palette letter whose color is closest to an [r, g, b]
function nearestLetter(c) {
  let best = null, least = Infinity;
  for (const [letter, hex] of Object.entries(settings.palette)) {
    const p = rgbOf(hex), distance = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
    if (distance < least) { least = distance; best = letter; }
  }
  return best;
}

// ===== sources: each gives 0..1 =====
function source(from, g, ctx) {
  if (from.startsWith("knob")) return knobs[+from.slice(4) - 1] ?? 0;
  if (from.startsWith("data:")) return dataSource(from.slice(5), g);
  switch (from) {
    case "height": return g.y / piece.H;
    case "time": return g.x / piece.W;
    case "width": return clamp((g.w - 1) / 7, 0, 1);            // 1 unit wide = 0, 8 units = 1
    case "bright": return brightness(toHex(ctx.rgb));
    case "hue": return hsl(toHex(ctx.rgb))[0] / 360;
    case "sat": return hsl(toHex(ctx.rgb))[1] / 100;
    case "bar": return g.k / Math.max(1, g.voice.count - 1);
    case "voice": return g.voice.index / Math.max(1, g.voice.of - 1);
    case "phrase": return g.voice.phrase / Math.max(1, piece.phrases.length - 1);
    case "random": return g.rnd;
    case "gate": return g.gate != null && clock - g.hitAt < g.gate ? 1 : 0;
    case "played": return g.hits > 0 ? 1 : 0;
    case "wave": return (Math.sin(2 * Math.PI * (clock / 8 - g.x / piece.W)) + 1) / 2;
    case "count": return Math.min(1, g.hits / 8);
    case "one": return 1;
    case "pitch": return clamp((quantize(Math.round(ctx.sound.pitch), scaleNow()) - 36) / 60, 0, 1);   // 36…96
    case "loud": return clamp(ctx.sound.loudness / 127, 0, 1);
    case "notein": return noteIn.pitch / 127;
    case "velin": return noteIn.vel / 127;
  }
  return 0;
}
function shape(curve, t) {               // the response: how a connection moves through its range
  switch (curve) {
    case "smooth": return t * t * (3 - 2 * t);
    case "in": return t * t;
    case "out": return Math.sqrt(t);
    case "steps": return Math.min(3, Math.floor(t * 4)) / 3;
  }
  return t;
}

// ===== envelopes: { a, d, s, r } in beats; cycle = repeat while held =====
const envById = id => envs.find(e => e.id === id);
function envShape(e, dt, gate) {         // level 0..1; dt = beats since the note started, gate = how long it's held
  if (dt < 0) return 0;
  const held = t => {
    if (e.cycle && e.a + e.d > 0) t %= (e.a + e.d);
    if (t < e.a) return t / e.a;
    if (t < e.a + e.d) return 1 - (1 - e.s) * (t - e.a) / e.d;
    return e.cycle ? 0 : e.s;
  };
  const v = dt < gate ? held(dt) : held(gate) * Math.max(0, 1 - (dt - gate) / Math.max(0.01, e.r));
  return clamp(v, 0, 1);
}
const envLength = (e, gate) => gate + e.r;
function envNow(id, g, at = clock - g.hitAt) {
  if (g.gate == null) return 0;
  if (id === GATE) return at >= 0 && at < g.gate ? 1 : 0;
  const e = envById(id); return e ? envShape(e, at, g.gate) : 1;
}
// "Timed" connections only mean something while playing; when stopped they're skipped so the drawing shows plain.
const isTimed = c => !!c.env || TIMED.has(c.from);
const numeric = (c, t) => c.lo + t * (c.hi - c.lo);
function combine(prev, v, how) { return how === "add" ? prev + v : how === "mul" ? prev * v : v; }

// ===== one vgraph through every connection: its look, sound and color =====
function evaluate(g, { atHit = false } = {}) {
  const look = { ...LOOK_REST }, sound = { ...DEFAULT_SOUND }, moving = [], outs = [];
  const ctx = { rgb: baseRgb(g).slice(), sound };
  conns.forEach((c, i) => {
    const isSound = TARGETS[c.to].g === "sound";
    if (!playing && isTimed(c) && !isSound) { outs[i] = 0; return; }
    let t = clamp(source(c.from, g, ctx), 0, 1);
    if (c.flip) t = 1 - t;
    const level = !c.env ? 1 : (isSound && atHit) ? 1 : envNow(c.env, g);
    if (c.to === "color") {        // the response picks where along the colors; the envelope fades it in
      outs[i] = shape(c.curve, t) * level;
      ctx.rgb = mix(ctx.rgb, gradient(lettersIn(c.through), shape(c.curve, t), c.blend), level);
      return;
    }
    const amount = outs[i] = shape(c.curve, t * level);
    const values = isSound ? sound : look;
    if (isSound && c.env && atHit && c.to !== "length") moving.push({ c, t, before: sound[c.to] });
    values[c.to] = combine(values[c.to], numeric(c, amount), c.combine);
  });
  editLook(look, g); editSound(sound, g);
  const set = edits[g.id] || {};         // a note value set by an edit doesn't move with an envelope
  return { look, sound, rgb: ctx.rgb, outs, moving: moving.filter(m => set[m.c.to] == null) };
}

// ===== the scale =====
// The scale now: settings.notes; or, while playing with changes ([{ notes, beats }]), the change the clock is in.
function changeAt() {
  const ch = settings.changes, total = ch.reduce((n, c) => n + c.beats, 0);
  if (!playing || !ch.length || !(total > 0)) return null;
  let t = clock % total, k = 0;
  while (t >= ch[k].beats && k < ch.length - 1) { t -= ch[k].beats; k++; }
  return { k, left: ch[k].beats - t };
}
function scaleNow() {
  const now = changeAt();
  return now ? settings.changes[now.k].notes : settings.notes;
}
function quantize(m, notes = settings.notes) {   // the nearest note in the scale (no notes: any note)
  if (!notes?.length) return m;
  for (let d = 0; d <= 6; d++) for (const n of [m - d, m + d]) if (notes.includes(((n % 12) + 12) % 12)) return n;
  return m;
}

// ===== a vgraph's note: s = { pitch, loudness, length, pan, cutoff, echo }; enveloped ones as curves in shaped =====
function soundOf(g, gateBeats) {
  const r = evaluate(g, { atHit: true }), s = r.sound;
  const gate = gateBeats * s.length, total = envLength(envById(1), gate);
  const note = { gate, hitAt: 0 }, shaped = {};          // the note on its own clock, to run envelopes along it
  for (const { c, t, before } of r.moving) {
    shaped[c.to] = Array.from({ length: 48 }, (_, i) => {
      const level = envNow(c.env, note, i / 47 * total);
      return combine(before, numeric(c, shape(c.curve, t * level)), c.combine);
    });
  }
  s.pitch = clamp(quantize(Math.round(s.pitch), scaleNow()), 0, 127);
  s.loudness = clamp(Math.round(s.loudness), 1, 127);
  return { s, shaped, gate, total, rgb: r.rgb, outs: r.outs };
}

// ===== color is timbre: hue = which harmonics, saturation = how much of them, lightness = how bright =====
function timbreOf(rgb) {
  const [h, s, l] = hsl(toHex(rgb));
  return [fmt(h / 360), fmt(s / 100), fmt(l / 100)];
}
// harmonic strengths: red has every harmonic, green the odd ones, blue hardly any; hues between blend
function spectrum(hue, saturation, count = 16) {
  const tones = [n => 1 / n, n => n % 2 ? 1 / n : 0, n => 1 / n ** 3];   // red, green, blue
  const place = ((hue % 1) + 1) % 1 * 3, from = Math.floor(place) % 3, to = (from + 1) % 3, mixing = place - Math.floor(place);
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    if (n === 1) return 1;
    return saturation * ((1 - mixing) * tones[from](n) + mixing * tones[to](n));
  });
}

// ===== instruments: the first matching rule's channel, else one per voice / phrase / all on 1 (never 10 or 16) =====
const AUTO_CHANNELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15];
const channelRule = g => channels.find(r => matches(r.who, g));
function channelOf(g) {
  const rule = channelRule(g);
  if (rule?.ch) return clamp(rule.ch, 1, 15);
  if (settings.channelBy === "one") return 1;
  const n = settings.channelBy === "phrase" ? g.voice.phrase : g.voice.n;
  return AUTO_CHANNELS[n % AUTO_CHANNELS.length];
}

// ===== notes out =====
// Every hit: work out its sound (which also sets how long its envelopes hold); with sound, send it as a note.
events.on("hit", (g, beats, sound) => {
  const snd = soundOf(g, beats);
  g.gate = snd.gate;
  if (sound) events.emit("note", noteFor(g, snd));
});
// notes in, with settings.notesIn "light": the vgraphs that would play this pitch light up, silently (whatever sent
// the note makes the sound)
events.on("notein", (pitch, vel) => {
  if (!(vel > 0) || settings.notesIn !== "light") return;
  if (!playing) play();
  for (const g of piece.vgraphs) if (isDrawn(g) && soundOf(g, 1).s.pitch === pitch) strike(g, 1, false);
});

// A note, as the "note" event carries it. ccs: [[controller, value]] for connections with "send as MIDI CC".
function noteFor(g, snd) {
  return {
    vgraph: g, sound: snd, pitch: snd.s.pitch, velocity: snd.s.loudness, channel: channelOf(g),
    timbre: timbreOf(snd.rgb),         // [hue, saturation, lightness], 0..1 (color is timbre, above)
    ms: Math.max(30, Math.round(snd.gate * 60000 / settings.tempo)),
    ccs: conns.map((c, i) => [c.cc, Math.round(clamp(snd.outs[i] ?? 0, 0, 1) * 127)]).filter(([n]) => n > 0),
  };
}
// Each instrument rule's General MIDI program (1–128), sent when play starts:  program <1-128> <channel>
const programMessages = () => channels.filter(r => r.program >= 1 && r.program <= 128).map(r => ["program", r.program, clamp(r.ch, 1, 15)]);

// avc-host.js: the engine as a patch bay module (src/js/avcolor.js uses it through AVC).
// The built-in synth is the studio's (studio/src/io.js), unchanged except that it plays into the module's
// output instead of the speakers: color is timbre (hue and saturation give the harmonics, lightness the
// filter), each note starts silent and fades in and out over 8 ms, overall volume follows how many notes
// sound, and at most MAX_VOICES sound at once.

let ac, master, echoIn;
const AHEAD = 0.03, FADE = 0.008, MAX_VOICES = 40, voices = [];
function setupSynth(context, out) {
  ac = context; master = ac.createGain(); master.gain.value = 0.4;
  const limit = ac.createDynamicsCompressor();
  limit.threshold.value = -12; limit.knee.value = 6; limit.ratio.value = 12; limit.attack.value = 0.003; limit.release.value = 0.2;
  master.connect(limit).connect(out);
  echoIn = ac.createGain(); const d = ac.createDelay(); d.delayTime.value = 0.36; const fb = ac.createGain(); fb.gain.value = 0.4;
  echoIn.connect(d); d.connect(fb).connect(d); d.connect(master);
}
function makeRoom(t) {
  voices.sort((p, q) => p.started - q.started);
  while (voices.length >= MAX_VOICES) {
    const old = voices.shift();
    old.edge.gain.cancelScheduledValues(t); old.edge.gain.setValueAtTime(old.edge.gain.value, t); old.edge.gain.linearRampToValueAtTime(0, t + 0.015);
    old.osc.stop(t + 0.02);
  }
}
function followLoudness(t) { master.gain.setTargetAtTime(0.4 / Math.sqrt(Math.max(1, voices.length / 6)), t, 0.08); }
const tones = new Map();
function toneFor([hue, saturation]) {
  const key = hue + "," + saturation;
  if (!tones.has(key)) {
    const strengths = [0, ...spectrum(hue, saturation)];
    tones.set(key, ac.createPeriodicWave(new Float32Array(strengths.length), Float32Array.from(strengths)));
  }
  return tones.get(key);
}
function synthNote({ s, shaped, gate, total }, timbre = [0, 0, 0.5]) {
  if (!ac) return;
  const t = ac.currentTime + AHEAD, o = ac.createOscillator(), f = ac.createBiquadFilter(), v = ac.createGain(), pan = ac.createStereoPanner(), send = ac.createGain();
  const edge = ac.createGain();
  v.gain.value = 0; edge.gain.value = 0;
  const brighter = 2 ** ((timbre[2] - 0.5) * 3), cutoff = hz => clamp(hz * brighter, 60, 18000);
  o.setPeriodicWave(toneFor(timbre)); o.frequency.value = 440 * 2 ** ((s.pitch - 69) / 12);
  f.type = "lowpass"; f.frequency.value = cutoff(s.cutoff);
  pan.pan.value = clamp(s.pan, -1, 1); send.gain.value = clamp(s.echo, 0, 1);
  const peak = s.loudness / 127 * 0.07, len = Math.max(0.08, total * 60 / settings.tempo), main = envById(1);
  const curve = (param, values) => param.setValueCurveAtTime(Float32Array.from(values), t, len);
  curve(v.gain, shaped.loudness
    ? shaped.loudness.map((x, i) => clamp(x, 0, 127) / 127 * 0.07 * envShape(main, i / 47 * total, gate))
    : Array.from({ length: 64 }, (_, i) => peak * envShape(main, i / 63 * total, gate)));
  const hz = m => 440 * 2 ** ((m - 69) / 12);
  if (shaped.pitch) curve(o.frequency, shaped.pitch.map(hz));
  if (shaped.cutoff) curve(f.frequency, shaped.cutoff.map(cutoff));
  if (shaped.pan) curve(pan.pan, shaped.pan.map(x => clamp(x, -1, 1)));
  if (shaped.echo) curve(send.gain, shaped.echo.map(x => clamp(x, 0, 1)));
  edge.gain.setValueAtTime(0, t); edge.gain.linearRampToValueAtTime(1, t + FADE);
  edge.gain.setValueAtTime(1, t + len - FADE); edge.gain.linearRampToValueAtTime(0, t + len);
  o.connect(f).connect(v).connect(edge).connect(pan); pan.connect(master); pan.connect(send).connect(echoIn);
  makeRoom(t);
  const voice = { osc: o, edge, started: t };
  voices.push(voice); followLoudness(t);
  o.start(t); o.stop(t + len + 0.05);
  o.onended = () => { o.disconnect(); pan.disconnect(); const i = voices.indexOf(voice); if (i >= 0) voices.splice(i, 1); followLoudness(ac.currentTime); };
}

return { events, loadExample, loadProject, projectData, generate, play, stop, advance, drawList, playLines, axis, hasLine, jumpTo, vgraphAt, incomingNote, command, EXAMPLES, MODES, setupSynth, synthNote, TARGETS, SOURCE_GROUPS, CURVES, COMBINE, conn, setKnob, incomingCC, SCALES, scaleFrom, scaleName, NOTE_NAMES, soundOf, isDrawn, knobs, noteIn, isPlaying: () => playing, settings: () => settings, piece: () => piece, curPhrase: () => curPhrase, conns: () => conns, envs: () => envs };
})();
