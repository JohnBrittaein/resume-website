// Step sequencer module: 16 steps on a grid of scale notes, sending MIDI to whatever it's
// patched to (Resynth, the color studio). Follows the shared transport.
const SCALES = { Major: [0, 2, 4, 5, 7, 9, 11], Minor: [0, 2, 3, 5, 7, 8, 10], Dorian: [0, 2, 3, 5, 7, 9, 10], Pentatonic: [0, 2, 4, 7, 9], Blues: [0, 3, 5, 6, 7, 10], Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const scaleNote = (scale, root, oct, row) => { const s = SCALES[scale], d = s.length; return 12 * (oct + 1) + root + 12 * Math.floor(row / d) + s[((row % d) + d) % d]; };
function initSeq(root, name) {
  const NAME = name || root.dataset.seq || "Sequencer";
  const $ = (s) => root.querySelector(s);
  const STEPS = 16, ROWS = 12;
  const grid = new Uint8Array(STEPS * ROWS); // 0 off, 1 on, 2 accent
  let scale = "Minor", key = 9, oct = 3, gate = 0.6, swing = 0, playStep = -1;
  // a starting pattern
  [[0, 0], [2, 2], [3, 4], [4, 7], [6, 4], [8, 0], [10, 3], [11, 5], [12, 7], [14, 9]].forEach(([s, r]) => { grid[s * ROWS + r] = s % 4 === 0 ? 2 : 1; });
  const cv = $("[data-seq-grid]"), g = cv.getContext("2d");
  function draw() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#0b0b0f"; g.fillRect(0, 0, W, H);
    const cw = W / STEPS, ch = H / ROWS, deg = SCALES[scale].length;
    for (let s = 0; s < STEPS; s++) {
      if (s % 4 === 0) { g.fillStyle = "rgba(255,255,255,0.04)"; g.fillRect(s * cw, 0, cw, H); }
      if (s === playStep) { g.fillStyle = "rgba(233,223,196,0.12)"; g.fillRect(s * cw, 0, cw, H); }
      for (let r = 0; r < ROWS; r++) {
        const v = grid[s * ROWS + r], y = H - (r + 1) * ch;
        if (r % deg === 0) { g.fillStyle = "rgba(255,255,255,0.03)"; g.fillRect(s * cw, y, cw, ch); }
        if (!v) continue;
        g.fillStyle = v === 2 ? "#ffd27a" : "#8fd3ff";
        g.globalAlpha = s === playStep ? 1 : 0.8;
        g.fillRect(s * cw + 2, y + 2, cw - 4, ch - 4);
        g.globalAlpha = 1;
      }
    }
    g.strokeStyle = "rgba(255,255,255,0.06)"; g.beginPath();
    for (let s = 1; s < STEPS; s++) { g.moveTo(s * cw, 0); g.lineTo(s * cw, H); }
    for (let r = 1; r < ROWS; r++) { g.moveTo(0, r * ch); g.lineTo(W, r * ch); }
    g.stroke();
    // note names down the side
    g.fillStyle = "rgba(233,223,196,0.45)"; g.font = "9px ui-monospace, monospace";
    for (let r = 0; r < ROWS; r += deg) { const n = scaleNote(scale, key, oct, r); g.fillText(NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1), 2, H - r * ch - 3); }
  }
  // click toggles, shift-click (or right-click) makes an accent, drag paints
  let paint = null;
  const cell = (e) => { const b = cv.getBoundingClientRect(); return [Math.floor(((e.clientX - b.left) / b.width) * STEPS), ROWS - 1 - Math.floor(((e.clientY - b.top) / b.height) * ROWS)]; };
  cv.addEventListener("contextmenu", (e) => e.preventDefault());
  cv.addEventListener("pointerdown", (e) => {
    e.preventDefault(); cv.setPointerCapture(e.pointerId);
    const [s, r] = cell(e), i = s * ROWS + r, accent = e.shiftKey || e.button === 2;
    paint = accent ? (grid[i] === 2 ? 0 : 2) : grid[i] ? 0 : 1;
    grid[i] = paint; draw();
  });
  cv.addEventListener("pointermove", (e) => { if (paint === null || !cv.hasPointerCapture(e.pointerId)) return; const [s, r] = cell(e); if (s >= 0 && s < STEPS && r >= 0 && r < ROWS) { grid[s * ROWS + r] = paint; draw(); } });
  cv.addEventListener("pointerup", () => { paint = null; });
  new ResizeObserver(draw).observe(cv);

  // controls
  const playBtn = $("[data-seq-play]"), bpmIn = $("[data-seq-bpm]"), keySel = $("[data-seq-key]"), scaleSel = $("[data-seq-scale]"), octOut = $("[data-seq-oct]");
  keySel.replaceChildren(...NOTE_NAMES.map((n, i) => new Option(n, i))); keySel.value = key;
  scaleSel.replaceChildren(...Object.keys(SCALES).map((n) => new Option(n, n))); scaleSel.value = scale;
  keySel.addEventListener("change", () => { key = +keySel.value; draw(); });
  scaleSel.addEventListener("change", () => { scale = scaleSel.value; draw(); });
  const showOct = () => { octOut.textContent = `Oct ${oct}`; draw(); };
  root.querySelectorAll("[data-seq-octave]").forEach((b) => b.addEventListener("click", () => { oct = Math.max(1, Math.min(6, oct + +b.dataset.seqOctave)); showOct(); }));
  $("[data-seq-clear]").addEventListener("click", () => { grid.fill(0); draw(); });
  $("[data-seq-random]").addEventListener("click", () => {
    grid.fill(0);
    let r = Math.floor(Math.random() * 5);
    for (let s = 0; s < STEPS; s++) if (Math.random() < 0.6) { r = Math.max(0, Math.min(ROWS - 1, r + Math.round((Math.random() - 0.5) * 4))); grid[s * ROWS + r] = Math.random() < 0.2 ? 2 : 1; }
    draw();
  });
  const gateK = AudioCore.knob($("[data-seq-knob='gate']"), (v) => { gate = 0.1 + 0.85 * (v / 100); $("[data-seq-val='gate']").textContent = `${v}%`; });
  const swingK = AudioCore.knob($("[data-seq-knob='swing']"), (v) => { swing = (v / 100) * 0.6; $("[data-seq-val='swing']").textContent = `${v}%`; });
  gate = 0.1 + 0.85 * (gateK.get() / 100); swing = (swingK.get() / 100) * 0.6;
  $("[data-seq-val='gate']").textContent = `${gateK.get()}%`; $("[data-seq-val='swing']").textContent = `${swingK.get()}%`;
  playBtn.addEventListener("click", () => { AudioCore.wake(); AudioCore.play(); });
  bpmIn.addEventListener("change", () => AudioCore.setBpm(+bpmIn.value || 110));
  AudioCore.onTransport((t) => { playBtn.setAttribute("aria-pressed", String(t.playing)); playBtn.textContent = t.playing ? "Stop" : "Play"; bpmIn.value = Math.round(t.bpm); if (!t.playing) { playStep = -1; draw(); } });
  bpmIn.value = AudioCore.transport().bpm;

  // playing: notes go out as MIDI along the patch cables
  AudioCore.register(NAME, { midiOut: true });
  AudioCore.stepper(4, (i, when, stepMs) => {
    const s = i % STEPS, at = when + (s % 2 ? swing * stepMs : 0), now = performance.now();
    setTimeout(() => { playStep = s; draw(); }, Math.max(0, at - now));
    for (let r = 0; r < ROWS; r++) {
      const v = grid[s * ROWS + r]; if (!v) continue;
      const note = scaleNote(scale, key, oct, r), vel = v === 2 ? 120 : 88;
      // stamped with the audio clock and sent now: whatever plays it starts exactly on the step
      const c = AudioCore.ctx(), t = c.currentTime + Math.max(0, at - now) / 1000 + 0.005;
      AudioCore.midi(NAME, { type: "on", note, vel, at: t });
      AudioCore.midi(NAME, { type: "off", note, at: t + (gate * stepMs) / 1000 });
    }
  });
  showOct();
}
AudioCore.defineType("Sequencer", initSeq);
document.querySelectorAll("[data-seq]").forEach((r) => initSeq(r));
