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
