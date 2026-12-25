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
