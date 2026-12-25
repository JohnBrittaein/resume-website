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
