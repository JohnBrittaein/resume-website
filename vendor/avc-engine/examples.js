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
