// AV Color: the Audio Visual Color Project as a patch bay module, running the project's own engine (AVC,
// built by scripts/build-avc.mjs). The picture plays as a score (notes out as MIDI and through the studio's
// synth), and MIDI coming in plays the picture: by default the shapes nearest each incoming pitch light up and
// animate through the piece's look connections, with velocity and pitch available as sources. The Connect tab
// edits the connections (any shape property to any sound or look target), MIDI sets what notes and CCs in do
// and how notes go out, and Play sets how the piece is played.
document.querySelectorAll("[data-avc]").forEach((root) => {
  const NAME = root.dataset.avc || "AV Color";
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const S = () => AVC.settings();
  const ctx = AudioCore.ctx(), out = ctx.createGain(), voiceGain = ctx.createGain();
  voiceGain.connect(out);
  AVC.setupSynth(ctx, voiceGain);
  AVC.loadExample("piece");
  let inMode = "animate", sendNotes = true, userMode = S().mode, visualizing = false;

  // ---------- drawing (the engine's drawList, traced on a canvas) ----------
  const cv = $("[data-avc-canvas]"), g = cv.getContext("2d");
  function frameOf(W, H) { const p = AVC.piece(), dl = AVC.drawList(W, H); return { p, dl, u: dl.frame[2] / p.W }; }
  function draw() {
    const p = AVC.piece(), dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth;
    const H = Math.round(Math.max(110, Math.min(220, (W * p.H) / p.W)));
    if (cv.style.height !== H + "px") cv.style.height = H + "px";
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { dl, u } = frameOf(W, H), [ox, oy, fw, fh] = dl.frame;
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    g.fillStyle = `rgb(${dl.background.join(",")})`; g.fillRect(ox, oy, fw, fh);
    for (const s of dl.shapes) {
      g.beginPath();
      for (const [kind, ...pts] of s.steps) {
        if (kind === "M") g.moveTo(...pts[0]); else if (kind === "L") g.lineTo(...pts[0]);
        else if (kind === "C") g.bezierCurveTo(...pts[0], ...pts[1], ...pts[2]); else if (kind === "Z") g.closePath();
      }
      const [r, gg, b, a] = s.rgba;
      g.fillStyle = `rgba(${Math.round(r * 255)},${Math.round(gg * 255)},${Math.round(b * 255)},${a})`; g.fill();
    }
    if (AVC.isPlaying() && S().playline && AVC.hasLine()) {
      g.lineWidth = 2;
      AVC.playLines().forEach((line, k) => {
        g.strokeStyle = `rgba(255,255,255,${k ? 0.5 : 0.85})`; g.beginPath();
        if (S().mode === "ripple") { const [cx, cy] = line.center || [p.W / 2, p.H / 2], r = Math.max(0.01, line.pos * u); g.moveTo(ox + cx * u + r, oy + cy * u); g.arc(ox + cx * u, oy + cy * u, r, 0, 2 * Math.PI); }
        else if (AVC.axis() === "x") { g.moveTo(ox + line.pos * u, oy); g.lineTo(ox + line.pos * u, oy + fh); }
        else { g.moveTo(ox, oy + line.pos * u); g.lineTo(ox + fw, oy + line.pos * u); }
        g.stroke();
      });
    }
    if (visualizing) { g.fillStyle = "rgba(255,255,255,0.6)"; g.font = "10px ui-monospace, monospace"; g.fillText("listening", 6, H - 6); }
  }
  let last = performance.now(), quietUntil = 0;
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = (now - last) / 1000; last = now;
    if (!AVC.isPlaying()) return;
    AVC.advance(dt); draw();
    // after a few quiet seconds, the listening display goes back to rest
    if (visualizing && now > quietUntil) { visualizing = false; AVC.stop(); S().mode = userMode; draw(); }
  })(last);
  new ResizeObserver(draw).observe(cv);
  cv.addEventListener("pointerdown", (e) => {
    const r = cv.getBoundingClientRect(), { dl, u } = frameOf(r.width, r.height), [ox, oy] = dl.frame;
    AudioCore.wake();
    if (!AudioCore.transport().playing) AudioCore.play(true);
    AVC.jumpTo((e.clientX - r.left - ox) / u, (e.clientY - r.top - oy) / u);
  });

  // ---------- notes out: the studio's synth, and MIDI (notes and CCs) along the patch cables ----------
  AVC.events.on("note", (n) => {
    if (visualizing) return;
    if (voiceGain.gain.value > 0.0005) AVC.synthNote(n.sound, n.timbre);
    if (!sendNotes) return;
    for (const [cc, value] of n.ccs) AudioCore.midi(NAME, { type: "cc", cc, value, ch: n.channel });
    AudioCore.midi(NAME, { type: "on", note: n.pitch, vel: n.velocity, ch: n.channel });
    setTimeout(() => AudioCore.midi(NAME, { type: "off", note: n.pitch, ch: n.channel }), n.ms);
  });

  // ---------- MIDI in ----------
  // "animate": the shapes nearest the pitch (same note, else same note name, else closest) light up silently,
  // through the engine's own light command, so the piece's look connections animate them
  function lightNearest(pitch, vel) {
    const shapes = AVC.piece().vgraphs.filter(AVC.isDrawn).map((v) => [v, AVC.soundOf(v, 1).s.pitch]);
    if (!shapes.length) return;
    let pick = shapes.filter(([, p]) => p === pitch);
    if (!pick.length) pick = shapes.filter(([, p]) => ((p - pitch) % 12 + 12) % 12 === 0);
    if (!pick.length) { const d = Math.min(...shapes.map(([, p]) => Math.abs(p - pitch))); pick = shapes.filter(([, p]) => Math.abs(p - pitch) === d); }
    if (!AVC.isPlaying()) { userMode = S().mode; S().mode = "listen"; visualizing = true; AVC.play(); }
    if (visualizing) quietUntil = performance.now() + 4000;
    AVC.command("light", ...pick.slice(0, 8).map(([v]) => String(v.id)), "for", String(0.5 + (vel / 127) * 1.5));
  }
  AudioCore.register(NAME, {
    out,
    midiOut: true,
    midiIn(m) {
      const ch = S().listenCh;
      if (m.type === "on") {
        AVC.incomingNote(m.note, m.vel || 100, ch);   // keeps note in (pitch, velocity) as a source; jumps if that's the mode
        if (inMode === "animate") lightNearest(m.note, m.vel || 100);
      } else if (m.type === "off") AVC.incomingNote(m.note, 0, ch);
      else if (m.type === "cc") { AVC.incomingCC(m.cc, m.value, ch); showKnobs(); }
      else if (m.type === "panic") AVC.incomingNote(0, 0, ch);
      if (!AVC.isPlaying()) draw();
    },
  });

  // ---------- transport ----------
  const playBtn = $("[data-avc-play]");
  playBtn.addEventListener("click", () => { AudioCore.wake(); AudioCore.play(); });
  AudioCore.onTransport((t) => {
    S().tempo = t.bpm;
    if (t.playing) { if (visualizing) { visualizing = false; AVC.stop(); S().mode = userMode; } if (!AVC.isPlaying()) AVC.play(); }
    else if (AVC.isPlaying() && !visualizing) { AVC.stop(); draw(); }
    playBtn.setAttribute("aria-pressed", String(t.playing)); playBtn.textContent = t.playing ? "Stop" : "Play";
  });

  // ---------- piece, key and scale ----------
  const pieceSel = $("[data-avc-piece]"), fileIn = $("[data-avc-file]"), keySel = $("[data-avc-key]"), scaleSel = $("[data-avc-scale]");
  pieceSel.replaceChildren(...Object.entries(AVC.EXAMPLES).map(([k, ex]) => new Option(ex.name, k)), new Option("Open piece\u2026", "open"));
  pieceSel.value = "piece";
  keySel.replaceChildren(...AVC.NOTE_NAMES.map((n, i) => new Option(n, i)));
  scaleSel.replaceChildren(...Object.keys(AVC.SCALES).map((n) => new Option(n, n)));
  function loaded() { userMode = S().mode; S().tempo = AudioCore.transport().bpm; syncAll(); }
  pieceSel.addEventListener("change", () => {
    if (pieceSel.value === "open") { fileIn.click(); return; }
    const was = AVC.isPlaying() && !visualizing; AVC.loadExample(pieceSel.value); loaded(); if (was) AVC.play();
  });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; fileIn.value = "";
    if (!f) return;
    try { AVC.loadProject(JSON.parse(await f.text())); AVC.generate(); pieceSel.add(new Option(f.name.replace(/\.json$/i, ""), "file"), pieceSel.options.length - 1); pieceSel.value = "file"; loaded(); }
    catch { pieceSel.value = "piece"; }
  });
  // choosing a key or scale replaces the piece's key changes with that one key
  const setScale = () => { const s = S(); s.root = +keySel.value; s.scale = scaleSel.value; s.notes = AVC.scaleFrom(s.scale, s.root); s.changes = []; draw(); };
  keySel.addEventListener("change", setScale); scaleSel.addEventListener("change", setScale);

  // ---------- tabs ----------
  $$("[data-avc-tabbtn]").forEach((b) => b.addEventListener("click", () => {
    $$("[data-avc-tabbtn]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    $$("[data-avc-tab]").forEach((t) => { t.hidden = t.dataset.avcTab !== b.dataset.avcTabbtn; });
  }));

  // ---------- Connect: the connections, top to bottom ----------
  const connsEl = $("[data-avc-conns]");
  const opt = (v, t) => new Option(t, v);
  const group = (label, entries) => { const og = document.createElement("optgroup"); og.label = label; og.append(...entries.map(([v, t]) => opt(v, t))); return og; };
  function renderConns() {
    const T = AVC.TARGETS;
    connsEl.replaceChildren(...AVC.conns().map((c, i) => {
      const row = document.createElement("div"); row.className = "avc__conn";
      const to = document.createElement("select"); to.className = "rv__select"; to.setAttribute("aria-label", "Target");
      to.append(group("Sound", Object.entries(T).filter(([, t]) => t.g === "sound").map(([k, t]) => [k, t.label])), group("Look", Object.entries(T).filter(([, t]) => t.g === "look" && !t.color).map(([k, t]) => [k, t.label])));
      to.value = c.to;
      const from = document.createElement("select"); from.className = "rv__select"; from.setAttribute("aria-label", "Source");
      from.append(...Object.entries(AVC.SOURCE_GROUPS).map(([label, ent]) => group(label, Object.entries(ent))));
      from.value = c.from;
      const num = (v, label) => { const n = document.createElement("input"); n.type = "number"; n.step = "any"; n.value = +(+v).toFixed(3); n.className = "rv__select avc__num"; n.setAttribute("aria-label", label); return n; };
      const lo = num(c.lo, "From"), hi = num(c.hi, "To");
      const env = document.createElement("select"); env.className = "rv__select"; env.setAttribute("aria-label", "Envelope");
      env.append(opt("0", "steady"), opt("-1", "while held"), ...AVC.envs().map((e) => opt(String(e.id), e.name)));
      env.value = String(c.env || 0);
      const kind = document.createElement("span"); kind.className = "avc__kind avc__kind--" + (T[c.to] ? T[c.to].g : "sound"); kind.title = T[c.to] ? T[c.to].g : "";
      const del = document.createElement("button"); del.type = "button"; del.className = "rv__btn avc__del"; del.textContent = "\u00d7"; del.setAttribute("aria-label", "Remove connection");
      to.addEventListener("change", () => { c.to = to.value; const t = T[c.to]; if (t && t.lo !== undefined) { c.lo = t.lo; c.hi = t.hi; } renderConns(); draw(); });
      from.addEventListener("change", () => { c.from = from.value; draw(); });
      lo.addEventListener("change", () => { c.lo = +lo.value; draw(); });
      hi.addEventListener("change", () => { c.hi = +hi.value; draw(); });
      env.addEventListener("change", () => { c.env = +env.value; draw(); });
      del.addEventListener("click", () => { AVC.conns().splice(i, 1); renderConns(); draw(); });
      const arrow = document.createElement("span"); arrow.className = "avc__arrow"; arrow.textContent = "\u2190";
      const dash = document.createElement("span"); dash.className = "avc__arrow"; dash.textContent = "\u2013";
      row.append(kind, to, arrow, from, lo, dash, hi, env, del);
      return row;
    }));
  }
  $("[data-avc-add]").addEventListener("click", () => { AVC.conns().push(AVC.conn({ to: "size", from: "velin", lo: 1, hi: 1.8 })); renderConns(); connsEl.scrollTop = connsEl.scrollHeight; });

  // ---------- MIDI tab ----------
  const inSel = $("[data-avc-in]"), ccIn = $("[data-avc-cc]"), byCh = $("[data-avc-by]"), sendSel = $("[data-avc-send]");
  inSel.addEventListener("change", () => { inMode = inSel.value; S().notesIn = inMode === "animate" ? "input" : inMode; });
  ccIn.addEventListener("change", () => { S().knobCC = Math.max(0, Math.min(120, +ccIn.value || 1)); });
  byCh.addEventListener("change", () => { S().channelBy = byCh.value; });
  sendSel.addEventListener("change", () => { sendNotes = sendSel.value === "on"; });
  const kn = $$("[data-avc-k]").map((el, i) => AudioCore.knob(el, (v) => { AVC.setKnob(i, v / 100); el.querySelector("output").textContent = String(v); draw(); }));
  function showKnobs() { kn.forEach((k, i) => { const v = Math.round(AVC.knobs[i] * 100); if (k.get() !== v) k.set(v); }); }
  const volK = AudioCore.knob($("[data-avc-knob='voice']"), (v) => { voiceGain.gain.value = Math.pow(v / 100, 2) * 1.5; $("[data-avc-val='voice']").textContent = v ? `${v}%` : "Off"; });
  voiceGain.gain.value = Math.pow(volK.get() / 100, 2) * 1.5; $("[data-avc-val='voice']").textContent = `${volK.get()}%`;

  // ---------- Play tab ----------
  const modeSel = $("[data-avc-mode]"), dirSel = $("[data-avc-dir]"), endSel = $("[data-avc-end]"), linesSel = $("[data-avc-lines]"), gapIn = $("[data-avc-gap]");
  modeSel.replaceChildren(...Object.entries(AVC.MODES).map(([k, label]) => opt(k, label)));
  modeSel.addEventListener("change", () => { userMode = modeSel.value; if (!visualizing) S().mode = modeSel.value; draw(); });
  dirSel.addEventListener("change", () => { S().direction = dirSel.value; });
  endSel.addEventListener("change", () => { S().ending = endSel.value; });
  linesSel.addEventListener("change", () => { S().lines = +linesSel.value; });
  gapIn.addEventListener("change", () => { S().lineGap = Math.max(0.5, +gapIn.value || 4); });

  function syncAll() {
    const s = S();
    keySel.value = s.root; scaleSel.value = AVC.SCALES[s.scale] ? s.scale : AVC.scaleName(s.notes, s.root);
    s.notesIn = inMode === "animate" ? "input" : inMode; inSel.value = inMode;
    ccIn.value = s.knobCC; byCh.value = s.channelBy; sendSel.value = sendNotes ? "on" : "off";
    modeSel.value = userMode; dirSel.value = s.direction; endSel.value = s.ending; linesSel.value = String(Math.min(4, s.lines)); gapIn.value = s.lineGap;
    renderConns(); showKnobs(); draw();
  }
  loaded();
});
