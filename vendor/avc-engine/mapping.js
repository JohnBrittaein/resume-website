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
