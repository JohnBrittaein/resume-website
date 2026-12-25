// AV Color: the Audio Visual Color Project as a patch bay module. The project's own engine (AVC, built
// by scripts/build-avc.mjs) does everything: the pieces, the play lines, the connections from shape to
// sound, and the studio's built-in synth. This is a compact front end for it: pick a piece (or open one
// saved from the full studio), how it plays, and what MIDI coming in does. Every note goes out as MIDI and
// through the synth; the engine's clock follows the patch bay's transport.
document.querySelectorAll("[data-avc]").forEach((root) => {
  const NAME = root.dataset.avc || "AV Color";
  const $ = (s) => root.querySelector(s);
  const ctx = AudioCore.ctx(), out = ctx.createGain(), voiceGain = ctx.createGain();
  voiceGain.connect(out);
  AVC.setupSynth(ctx, voiceGain);
  AVC.loadExample("piece");

  // ---------- drawing (the engine's drawList, traced on a canvas) ----------
  const cv = $("[data-avc-canvas]"), g = cv.getContext("2d");
  function draw() {
    const p = AVC.piece(), dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth;
    const H = Math.round(Math.max(120, Math.min(260, (W * p.H) / p.W)));
    if (cv.style.height !== H + "px") cv.style.height = H + "px";
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dl = AVC.drawList(W, H), [ox, oy, fw, fh] = dl.frame, u = fw / p.W;
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    g.fillStyle = `rgb(${dl.background.join(",")})`; g.fillRect(ox, oy, fw, fh);
    for (const s of dl.shapes) {
      g.beginPath();
      for (const [kind, ...pts] of s.steps) {
        if (kind === "M") g.moveTo(...pts[0]);
        else if (kind === "L") g.lineTo(...pts[0]);
        else if (kind === "C") g.bezierCurveTo(...pts[0], ...pts[1], ...pts[2]);
        else if (kind === "Z") g.closePath();
      }
      const [r, gg, b, a] = s.rgba;
      g.fillStyle = `rgba(${Math.round(r * 255)},${Math.round(gg * 255)},${Math.round(b * 255)},${a})`;
      g.fill();
    }
    if (AVC.isPlaying() && AVC.settings().playline) {
      g.lineWidth = 2;
      AVC.playLines().forEach((line, k) => {
        g.strokeStyle = `rgba(255,255,255,${k ? 0.5 : 0.85})`; g.beginPath();
        if (AVC.settings().mode === "ripple") { const [cx, cy] = line.center || [p.W / 2, p.H / 2], r = Math.max(0.01, line.pos * u); g.moveTo(ox + cx * u + r, oy + cy * u); g.arc(ox + cx * u, oy + cy * u, r, 0, 2 * Math.PI); }
        else if (AVC.hasLine() && AVC.axis() === "x") { g.moveTo(ox + line.pos * u, oy); g.lineTo(ox + line.pos * u, oy + fh); }
        else if (AVC.hasLine() && AVC.axis() === "y") { g.moveTo(ox, oy + line.pos * u); g.lineTo(ox + fw, oy + line.pos * u); }
        g.stroke();
      });
    }
  }
  let last = performance.now();
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = (now - last) / 1000; last = now;
    if (AVC.isPlaying()) { AVC.advance(dt); draw(); }
  })(last);
  new ResizeObserver(draw).observe(cv);
  // click the drawing: the play line jumps there (as in the studio)
  cv.addEventListener("pointerdown", (e) => {
    const p = AVC.piece(), r = cv.getBoundingClientRect(), dl = AVC.drawList(r.width, r.height), [ox, oy, fw] = dl.frame, u = fw / p.W;
    AudioCore.wake();
    if (!AudioCore.transport().playing) AudioCore.play(true);
    AVC.jumpTo((e.clientX - r.left - ox) / u, (e.clientY - r.top - oy) / u);
  });

  // ---------- notes out: the studio's synth, and MIDI along the patch cables ----------
  AVC.events.on("note", (n) => {
    if (voiceGain.gain.value > 0.0005) AVC.synthNote(n.sound, n.timbre);
    AudioCore.midi(NAME, { type: "on", note: n.pitch, vel: n.velocity });
    setTimeout(() => AudioCore.midi(NAME, { type: "off", note: n.pitch }), n.ms);
  });
  AudioCore.register(NAME, {
    out,
    midiOut: true,
    // notes in, as the studio does them: jump to a phrase, light the shapes that would play that pitch, or only listen
    midiIn(m) {
      if (m.type === "on") AVC.incomingNote(m.note, m.vel || 100, AVC.settings().listenCh);
      else if (m.type === "off") AVC.incomingNote(m.note, 0, AVC.settings().listenCh);
      if (!AVC.isPlaying()) draw();
    },
  });

  // ---------- transport ----------
  const playBtn = $("[data-avc-play]");
  playBtn.addEventListener("click", () => { AudioCore.wake(); AudioCore.play(); });
  AudioCore.onTransport((t) => {
    AVC.settings().tempo = t.bpm;
    if (t.playing && !AVC.isPlaying()) AVC.play();
    if (!t.playing && AVC.isPlaying()) { AVC.stop(); draw(); }
    playBtn.setAttribute("aria-pressed", String(t.playing)); playBtn.textContent = t.playing ? "Stop" : "Play";
  });

  // ---------- controls ----------
  const pieceSel = $("[data-avc-piece]"), fileIn = $("[data-avc-file]"), modeSel = $("[data-avc-mode]"), linesSel = $("[data-avc-lines]"), inSel = $("[data-avc-in]");
  pieceSel.replaceChildren(...Object.entries(AVC.EXAMPLES).map(([k, ex]) => new Option(ex.name, k)), new Option("Open piece\u2026", "open"));
  pieceSel.value = "piece";
  modeSel.replaceChildren(...Object.entries(AVC.MODES).map(([k, label]) => new Option(label, k)));
  const syncControls = () => { const s = AVC.settings(); modeSel.value = s.mode; linesSel.value = String(Math.min(4, s.lines)); inSel.value = s.notesIn; s.tempo = AudioCore.transport().bpm; draw(); };
  pieceSel.addEventListener("change", () => {
    if (pieceSel.value === "open") { fileIn.click(); return; }
    const was = AVC.isPlaying(); AVC.loadExample(pieceSel.value); syncControls(); if (was) AVC.play();
  });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; fileIn.value = "";
    if (!f) return;
    try { AVC.loadProject(JSON.parse(await f.text())); AVC.generate(); pieceSel.add(new Option(f.name.replace(/\.json$/i, ""), "file"), pieceSel.options.length - 1); pieceSel.value = "file"; syncControls(); }
    catch { pieceSel.value = "piece"; }
  });
  modeSel.addEventListener("change", () => { AVC.settings().mode = modeSel.value; draw(); });
  linesSel.addEventListener("change", () => { AVC.settings().lines = +linesSel.value; });
  inSel.addEventListener("change", () => { AVC.settings().notesIn = inSel.value; });
  const volK = AudioCore.knob($("[data-avc-knob='voice']"), (v) => { voiceGain.gain.value = Math.pow(v / 100, 2) * 1.5; $("[data-avc-val='voice']").textContent = v ? `${v}%` : "Off"; });
  voiceGain.gain.value = Math.pow(volK.get() / 100, 2) * 1.5; $("[data-avc-val='voice']").textContent = `${volK.get()}%`;
  syncControls();
});
