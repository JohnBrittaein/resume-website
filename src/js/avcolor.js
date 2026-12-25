// Color Studio: a plugin-sized version of the Audio Visual Color Project. Shapes on a grid are
// the score: left to right is time, height is pitch (in a scale), and a play line sweeps across
// with the shared transport. How a shape looks decides how it sounds: brightness is loudness, a
// square holds for its length, a circle is short, a triangle is accented, a diamond is an octave
// up. Every note goes out as MIDI and through a small built-in voice; MIDI coming in lights up
// the shapes on that note's row and sounds them.
document.querySelectorAll("[data-avc]").forEach((root) => {
  const NAME = root.dataset.avc || "Color Studio";
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const COLS = 16, ROWS = 10;
  const COLORS = ["#d7263d", "#f28c28", "#f4c430", "#2e8b57", "#1b4f9c", "#efe6cd"];
  const WAVE = { "#d7263d": "sawtooth", "#f28c28": "sawtooth", "#f4c430": "triangle", "#2e8b57": "square", "#1b4f9c": "sine", "#efe6cd": "triangle" };
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  // a small Albers-like starting piece
  let shapes = [
    { c: 0, r: 2, len: 4, shape: "square", color: "#1b4f9c" }, { c: 4, r: 4, len: 2, shape: "circle", color: "#f4c430" }, { c: 6, r: 5, len: 2, shape: "triangle", color: "#d7263d" },
    { c: 8, r: 3, len: 4, shape: "square", color: "#2e8b57" }, { c: 12, r: 6, len: 1, shape: "diamond", color: "#efe6cd" }, { c: 13, r: 4, len: 3, shape: "square", color: "#f28c28" },
  ];
  let tool = "square", color = COLORS[4], scale = "Pentatonic", key = 2, oct = 3, line = -1;
  const lit = new Map(); // shape -> until (ms)

  // ---------- drawing ----------
  const cv = $("[data-avc-canvas]"), g = cv.getContext("2d");
  function path(sh, x, y, w, h) {
    g.beginPath();
    if (sh === "circle") { const r = Math.min(w, h) / 2; g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI); }
    else if (sh === "triangle") { g.moveTo(x, y + h); g.lineTo(x + w / 2, y); g.lineTo(x + w, y + h); g.closePath(); }
    else if (sh === "diamond") { g.moveTo(x + w / 2, y); g.lineTo(x + w, y + h / 2); g.lineTo(x + w / 2, y + h); g.lineTo(x, y + h / 2); g.closePath(); }
    else g.rect(x, y, w, h);
  }
  function draw() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#14141a"; g.fillRect(0, 0, W, H);
    const cw = W / COLS, ch = H / ROWS, now = performance.now();
    g.strokeStyle = "rgba(255,255,255,0.05)"; g.beginPath();
    for (let c = 1; c < COLS; c++) { g.moveTo(c * cw, 0); g.lineTo(c * cw, H); }
    for (let r = 1; r < ROWS; r++) { g.moveTo(0, r * ch); g.lineTo(W, r * ch); }
    g.stroke();
    for (const s of shapes) {
      const on = (lit.get(s) || 0) > now, x = s.c * cw + 2, y = H - (s.r + 1) * ch + 2;
      path(s.shape, x, y, s.len * cw - 4, ch - 4);
      g.fillStyle = s.color; g.globalAlpha = on ? 1 : 0.72; g.fill(); g.globalAlpha = 1;
      if (on) { g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke(); g.lineWidth = 1; }
    }
    if (line >= 0) { g.fillStyle = "rgba(255,255,255,0.85)"; g.fillRect(line * cw, 0, 2, H); }
  }
  (function loop() { requestAnimationFrame(loop); draw(); })();

  // ---------- editing: click an empty cell and drag right to draw a shape; click a shape to remove it ----------
  let making = null;
  const cell = (e) => { const b = cv.getBoundingClientRect(); return [Math.max(0, Math.min(COLS - 1, Math.floor(((e.clientX - b.left) / b.width) * COLS))), Math.max(0, Math.min(ROWS - 1, ROWS - 1 - Math.floor(((e.clientY - b.top) / b.height) * ROWS)))]; };
  const at = (c, r) => shapes.find((s) => s.r === r && c >= s.c && c < s.c + s.len);
  cv.addEventListener("contextmenu", (e) => e.preventDefault());
  cv.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const [c, r] = cell(e), hit = at(c, r);
    if (hit) { shapes = shapes.filter((s) => s !== hit); return; }
    if (e.button === 2) return;
    making = { c, r, len: 1, shape: tool, color };
    shapes.push(making); cv.setPointerCapture(e.pointerId);
    voice(noteOf(making), velOf(making), 0.25, making);
  });
  cv.addEventListener("pointermove", (e) => {
    if (!making) return;
    const [c] = cell(e);
    let len = Math.max(1, c - making.c + 1);
    // don't run into the next shape on the row
    for (const s of shapes) if (s !== making && s.r === making.r && s.c > making.c) len = Math.min(len, s.c - making.c);
    making.len = len;
  });
  cv.addEventListener("pointerup", () => { making = null; });

  // ---------- tools ----------
  $$("[data-avc-shape]").forEach((b) => b.addEventListener("click", () => { tool = b.dataset.avcShape; $$("[data-avc-shape]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }));
  $$("[data-avc-color]").forEach((b) => { b.style.background = b.dataset.avcColor; b.addEventListener("click", () => { color = b.dataset.avcColor; $$("[data-avc-color]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }); });
  const scaleSel = $("[data-avc-scale]"), keySel = $("[data-avc-key]");
  scaleSel.replaceChildren(...Object.keys(SCALES).map((n) => new Option(n, n))); scaleSel.value = scale;
  keySel.replaceChildren(...NOTE_NAMES.map((n, i) => new Option(n, i))); keySel.value = key;
  scaleSel.addEventListener("change", () => { scale = scaleSel.value; });
  keySel.addEventListener("change", () => { key = +keySel.value; });
  $("[data-avc-clear]").addEventListener("click", () => { shapes = []; });
  const playBtn = $("[data-avc-play]");
  playBtn.addEventListener("click", () => { AudioCore.wake(); AudioCore.play(); });
  AudioCore.onTransport((t) => { playBtn.setAttribute("aria-pressed", String(t.playing)); playBtn.textContent = t.playing ? "Stop" : "Play"; if (!t.playing) line = -1; });

  // ---------- sound: MIDI out, plus a small voice of its own ----------
  const noteOf = (s) => scaleNote(scale, key, oct, s.r) + (s.shape === "diamond" ? 12 : 0);
  const velOf = (s) => Math.min(127, Math.round((40 + 80 * lum(s.color)) * (s.shape === "triangle" ? 1.3 : 1)));
  const ctx = AudioCore.ctx(), out = ctx.createGain(), voiceGain = ctx.createGain();
  voiceGain.connect(out);
  const volK = AudioCore.knob($("[data-avc-knob='voice']"), (v) => { voiceGain.gain.value = Math.pow(v / 100, 2) * 0.6; $("[data-avc-val='voice']").textContent = v ? `${v}%` : "Off"; });
  voiceGain.gain.value = Math.pow(volK.get() / 100, 2) * 0.6; $("[data-avc-val='voice']").textContent = `${volK.get()}%`;
  function voice(note, vel, dur, shape) {
    const t = ctx.currentTime, o = ctx.createOscillator(), env = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = shape ? WAVE[shape.color] || "triangle" : "triangle";
    o.frequency.value = 440 * Math.pow(2, (note - 69) / 12);
    lp.type = "lowpass"; lp.frequency.value = 1200 + 3000 * (vel / 127);
    const a = (vel / 127) * 0.35, short = shape && shape.shape === "circle";
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(a, t + 0.008);
    env.gain.setTargetAtTime(a * (short ? 0.2 : 0.6), t + 0.02, short ? 0.03 : 0.2);
    env.gain.setTargetAtTime(0, t + dur, 0.06);
    o.connect(lp).connect(env).connect(voiceGain); o.start(t); o.stop(t + dur + 0.5);
  }
  AudioCore.register(NAME, {
    out,
    midiOut: true,
    // notes coming in light up the shapes on that row and sound them
    midiIn(m) {
      if (m.type !== "on") return;
      const now = performance.now();
      let best = 0, bd = Infinity;
      for (let r = 0; r < ROWS; r++) { const d = Math.abs(scaleNote(scale, key, oct, r) - m.note); if (d < bd) { bd = d; best = r; } }
      const row = shapes.filter((s) => s.r === best);
      row.forEach((s) => lit.set(s, now + 250));
      voice(m.note, m.vel || 100, 0.25, row[0] || null);
    },
  });
  AudioCore.stepper(4, (i, when, stepMs) => {
    const c = i % COLS, now = performance.now(), wait = Math.max(0, when - now);
    setTimeout(() => { line = c; }, wait);
    for (const s of shapes) {
      if (s.c !== c) continue;
      const note = noteOf(s), vel = velOf(s), len = s.shape === "circle" ? 0.35 : s.len * 0.95, dur = (len * stepMs) / 1000;
      setTimeout(() => { lit.set(s, performance.now() + len * stepMs); voice(note, vel, dur, s); AudioCore.midi(NAME, { type: "on", note, vel }); }, wait);
      setTimeout(() => AudioCore.midi(NAME, { type: "off", note }), wait + len * stepMs);
    }
  });
});
