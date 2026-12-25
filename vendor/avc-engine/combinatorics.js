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
