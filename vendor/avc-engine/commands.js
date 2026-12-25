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
