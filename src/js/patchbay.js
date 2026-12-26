// Patch bay on /lab/patch-bay/: every module is a window in a workspace, with its jacks in its
// title bar. Audio cables run between audio jacks and MIDI cables between MIDI jacks; AudioCore
// does the routing. Windows can be dragged anywhere; the layout and patches are kept in this browser.
document.querySelectorAll("[data-patchbay]").forEach((bar) => {
  const space = document.querySelector("[data-pb-space]"), svg = space.querySelector("[data-pb-cables]");
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const ctx = AudioCore.ctx();
  const lerpExp = (a, b, x) => a * Math.pow(b / a, x);

  // ---------- utilities ----------
  const dIn = ctx.createGain(), dOut = ctx.createGain(), dDry = ctx.createGain(), dWet = ctx.createGain();
  const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = "explicit";
  const dl = ctx.createDelay(2), dr = ctx.createDelay(2), fbL = ctx.createGain(), fbR = ctx.createGain(), merge = ctx.createChannelMerger(2);
  dIn.connect(dDry).connect(dOut);
  dIn.connect(mono).connect(dl);
  dl.connect(fbL).connect(dr); dr.connect(fbR).connect(dl);
  dl.connect(merge, 0, 0); dr.connect(merge, 0, 1); merge.connect(dWet).connect(dOut);
  const fIn = ctx.createGain(), biq = ctx.createBiquadFilter(), fOut = ctx.createGain();
  fIn.connect(biq).connect(fOut);
  const rIn = ctx.createGain(), rDest = ctx.createMediaStreamDestination();
  rIn.connect(rDest);
  AudioCore.register("Delay", { in: dIn, out: dOut });
  AudioCore.register("Filter", { in: fIn, out: fOut });
  const meterA = ctx.createAnalyser(); meterA.fftSize = 1024; AudioCore.master().connect(meterA);
  const val = {}, knobs = {};
  const set = {
    "delay-time": (v) => { const t = lerpExp(0.03, 1.2, v / 100); dl.delayTime.setTargetAtTime(t, ctx.currentTime, 0.05); dr.delayTime.setTargetAtTime(t, ctx.currentTime, 0.05); return `${Math.round(t * 1000)} ms`; },
    "delay-fb": (v) => { const g = (v / 100) * 0.9; fbL.gain.value = g; fbR.gain.value = g; return `${v}%`; },
    "delay-mix": (v) => { const m = v / 100; dDry.gain.value = Math.cos((m * Math.PI) / 2); dWet.gain.value = Math.sin((m * Math.PI) / 2); return `${v}%`; },
    "filter-cut": (v) => { const f = lerpExp(40, 18000, v / 100); biq.frequency.setTargetAtTime(f, ctx.currentTime, 0.02); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} k`; },
    "filter-res": (v) => { biq.Q.value = lerpExp(0.5, 18, v / 100); return `${v}%`; },
    "out-vol": (v) => { AudioCore.master().gain.setTargetAtTime(Math.pow(v / 100, 2) * 1.5, ctx.currentTime, 0.02); return `${v}%`; },
  };
  $$("[data-pb-knob]").forEach((el) => {
    const name = el.dataset.pbKnob, out = document.querySelector(`[data-pb-val="${name}"]`);
    knobs[name] = AudioCore.knob(el, (v) => { val[name] = v; out.textContent = set[name](v); });
    val[name] = knobs[name].get(); out.textContent = set[name](val[name]);
  });
  const ftype = $("[data-pb-ftype]");
  ftype.addEventListener("change", () => { biq.type = ftype.value; });
  biq.type = ftype.value;
  // ---------- Recorder: a cassette deck ----------
  // Records whatever is patched in. Plays the take back like a cassette: varispeed (pitch and time together),
  // wow and flutter (slow and fast speed wobble), tape drive (saturation), hiss and a soft top end, forward or
  // reversed. Rewind winds back fast with the tape against the head. Monitor sends the input through the same
  // tape colour (wow and flutter by a modulated delay). Eject saves the take as a WAV.
  const tOut = ctx.createGain(), tShape = ctx.createWaveShaper(), tLp = ctx.createBiquadFilter(), tHp = ctx.createBiquadFilter(), tGain = ctx.createGain();
  tLp.type = "lowpass"; tLp.frequency.value = 11000; tLp.Q.value = 0.5; tHp.type = "highpass"; tHp.frequency.value = 45;
  tShape.oversample = "2x"; tShape.connect(tLp).connect(tHp).connect(tGain).connect(tOut);
  const hissG = ctx.createGain(); hissG.gain.value = 0; hissG.connect(tOut);
  const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), nd = nb.getChannelData(0);
  for (let i = 0, y = 0; i < nd.length; i++) { const w = Math.random() * 2 - 1; y = 0.6 * y + 0.4 * w; nd[i] = (w - y) * 0.5; } // hiss: brighter than white
  const wowO = ctx.createOscillator(), wowG = ctx.createGain(), flutO = ctx.createOscillator(), flutG = ctx.createGain();
  wowO.frequency.value = 0.55; flutO.frequency.value = 7.3; wowO.connect(wowG); flutO.connect(flutG); wowO.start(); flutO.start();
  const hissSrc = ctx.createBufferSource(); hissSrc.buffer = nb; hissSrc.loop = true; hissSrc.connect(hissG); hissSrc.start();
  const rewG = ctx.createGain(); rewG.gain.value = 0.3; rewG.connect(tShape);
  const monG = ctx.createGain(), monD = ctx.createDelay(0.05), wowD = ctx.createGain(), flutD = ctx.createGain();
  monG.gain.value = 0; monD.delayTime.value = 0.012; wowO.connect(wowD).connect(monD.delayTime); flutO.connect(flutD).connect(monD.delayTime);
  rIn.connect(monG).connect(monD).connect(tShape);
  const inA = ctx.createAnalyser(), outA = ctx.createAnalyser(); inA.fftSize = outA.fftSize = 1024;
  rIn.connect(inA); tOut.connect(outA);
  AudioCore.register("Recorder", { in: rIn, out: tOut });
  let take = null, revTake = null, rec = null, chunks = [], src = null, state = "stop", pos = 0, recStart = 0, loop = false, rate = 1, dir = 1, monitor = false, rewStart = 0;
  const REW = 9, rewRate = (now) => Math.min(REW, 1.5 + ((now - rewStart) / 500) * (REW - 1.5));
  const reverseOf = (b) => {
    const r = ctx.createBuffer(b.numberOfChannels, b.length, b.sampleRate);
    for (let c = 0; c < b.numberOfChannels; c++) { const s = b.getChannelData(c), d = r.getChannelData(c); for (let i = 0, n = s.length; i < n; i++) d[i] = s[n - 1 - i]; }
    return r;
  };
  const tape = { speed: 50, wow: 25, drive: 30, hiss: 15 };
  function setDrive() {
    const k = 1 + (tape.drive / 100) * 6, n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
    tShape.curve = c; tGain.gain.value = 0.9;
  }
  function applyTape() {
    rate = 0.5 + tape.speed / 100;
    const w = tape.wow / 100;
    wowG.gain.value = rate * 0.006 * w; flutG.gain.value = rate * 0.0025 * w;
    wowD.gain.value = (0.006 * w) / (2 * Math.PI * 0.55); flutD.gain.value = (0.0025 * w) / (2 * Math.PI * 7.3);
    hissG.gain.setTargetAtTime(Math.pow(tape.hiss / 100, 2) * 0.05 * (state === "play" || monitor ? 1 : 0), ctx.currentTime, 0.03);
    monG.gain.setTargetAtTime(monitor ? 1 : 0, ctx.currentTime, 0.02);
    tLp.frequency.value = 7000 + (1 - tape.drive / 100) * 6000;
    if (src) src.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.08);
    setDrive();
  }
  const fmtT = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${String(m).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`; };
  $$("[data-tape-knob]").forEach((el) => {
    const name = el.dataset.tapeKnob, outEl = el.querySelector("output");
    const show = (v) => (name === "speed" ? `${v - 50 > 0 ? "+" : ""}${v - 50}%` : `${v}%`);
    const k = AudioCore.knob(el, (v) => { tape[name] = v; outEl.textContent = show(v); applyTape(); });
    tape[name] = k.get(); outEl.textContent = show(tape[name]);
  });
  const keys = { rec: $("[data-tape-rec]"), play: $("[data-tape-play]"), loop: $("[data-tape-loop]"), rew: $("[data-tape-rew]"), rev: $("[data-tape-rev]"), mon: $("[data-tape-mon]") };
  function setState(s) {
    state = s;
    keys.rec.setAttribute("aria-pressed", String(s === "rec")); keys.play.setAttribute("aria-pressed", String(s === "play")); keys.rew.setAttribute("aria-pressed", String(s === "rew"));
    applyTape();
  }
  function stopPlay() {
    if (src) { src.onended = null; try { src.stop(); } catch {} src.disconnect(); src = null; }
  }
  function play() {
    if (!take) return;
    stopPlay();
    if (dir > 0 && pos >= take.duration - 0.05) pos = 0;
    if (dir < 0 && pos <= 0.05) pos = take.duration;
    src = ctx.createBufferSource(); src.buffer = dir > 0 ? take : revTake; src.loop = loop; src.playbackRate.value = rate;
    wowG.connect(src.playbackRate); flutG.connect(src.playbackRate);
    src.connect(tShape); src.start(ctx.currentTime, dir > 0 ? pos : take.duration - pos);
    src.onended = () => { if (state === "play" && !loop) { stopPlay(); pos = dir > 0 ? take.duration : 0; setState("stop"); } };
    setState("play");
  }
  // rewind: the reels speed up and the tape squeals backwards past the head, then it stops at the start
  function rewind() {
    if (!take || state === "rec") return;
    if (state === "rew") { stopPlay(); setState("stop"); return; }
    stopPlay();
    if (pos <= 0.02) { pos = 0; setState("stop"); return; }
    const t = ctx.currentTime;
    src = ctx.createBufferSource(); src.buffer = revTake;
    src.playbackRate.setValueAtTime(1.5, t); src.playbackRate.linearRampToValueAtTime(REW, t + 0.5);
    src.connect(rewG); src.start(t, take.duration - pos);
    src.onended = () => { if (state === "rew") { stopPlay(); pos = 0; setState("stop"); } };
    rewStart = performance.now(); setState("rew");
  }
  keys.rec.addEventListener("click", async () => {
    await AudioCore.wake();
    if (state === "rec") { rec.stop(); return; }
    stopPlay();
    chunks = []; rec = new MediaRecorder(rDest.stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      setState("stop");
      try { take = await ctx.decodeAudioData(await new Blob(chunks, { type: rec.mimeType || "audio/webm" }).arrayBuffer()); revTake = reverseOf(take); pos = 0; } catch { take = revTake = null; }
      rec = null;
    };
    rec.start(); recStart = performance.now(); setState("rec");
  });
  keys.play.addEventListener("click", () => { AudioCore.wake(); if (state === "rec") return; if (state === "play") { stopPlay(); setState("stop"); } else play(); });
  $("[data-tape-stop]").addEventListener("click", () => { if (state === "rec" && rec) rec.stop(); else { stopPlay(); setState("stop"); } });
  keys.rew.addEventListener("click", () => { AudioCore.wake(); rewind(); });
  keys.rev.addEventListener("click", () => { dir = -dir; keys.rev.setAttribute("aria-pressed", String(dir < 0)); if (state === "play") play(); });
  keys.mon.addEventListener("click", () => { AudioCore.wake(); monitor = !monitor; keys.mon.setAttribute("aria-pressed", String(monitor)); applyTape(); });
  keys.loop.addEventListener("click", () => { loop = !loop; keys.loop.setAttribute("aria-pressed", String(loop)); if (src) src.loop = loop; });
  $("[data-tape-eject]").addEventListener("click", () => {
    if (!take) return;
    const n = take.length, ch = take.numberOfChannels, buf = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) buf.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, "RIFF"); buf.setUint32(4, 36 + n * ch * 2, true); ws(8, "WAVE"); ws(12, "fmt "); buf.setUint32(16, 16, true); buf.setUint16(20, 1, true); buf.setUint16(22, ch, true);
    buf.setUint32(24, take.sampleRate, true); buf.setUint32(28, take.sampleRate * ch * 2, true); buf.setUint16(32, ch * 2, true); buf.setUint16(34, 16, true); ws(36, "data"); buf.setUint32(40, n * ch * 2, true);
    const data = [...Array(ch)].map((_, c) => take.getChannelData(c));
    for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) buf.setInt16(o, Math.max(-1, Math.min(1, data[c][i])) * 32767, true);
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([buf], { type: "audio/wav" })); a.download = `${tapeName.replace(/[^\w\- ]+/g, "").trim() || "tape"}.wav`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  // the deck: cassette shell, two reels (tape moves from one to the other), counter and a VU needle
  const deck = $("[data-tape-deck]"), dg = deck.getContext("2d"), tdA = new Float32Array(1024);
  let tapeName = localStorage.getItem("patchbay-tape-name") || "Side A", labelBox = null;
  deck.addEventListener("click", (e) => {
    if (!labelBox) return;
    const r = deck.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, [lx, ly, lw, lh] = labelBox;
    if (x < lx || x > lx + lw || y < ly || y > ly + lh) return;
    const n = (prompt("Name this tape", tapeName) || "").trim().slice(0, 28);
    if (n) { tapeName = n; localStorage.setItem("patchbay-tape-name", n); }
  });
  deck.addEventListener("pointermove", (e) => {
    if (!labelBox) return;
    const r = deck.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, [lx, ly, lw, lh] = labelBox;
    deck.style.cursor = x >= lx && x <= lx + lw && y >= ly && y <= ly + lh ? "text" : "";
  });
  let spin = 0, vu = 0, lastT = performance.now();
  (function drawDeck(now) {
    requestAnimationFrame(drawDeck);
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (state === "play" && take) {
      pos += dt * rate * dir;
      if (pos >= take.duration) pos = loop ? pos % take.duration : take.duration;
      if (pos < 0) pos = loop ? take.duration + pos : 0;
    }
    if (state === "rew" && take) pos = Math.max(0, pos - dt * rewRate(now));
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = deck.clientWidth, H = deck.clientHeight;
    if (deck.width !== Math.round(W * dpr)) { deck.width = Math.round(W * dpr); deck.height = Math.round(H * dpr); }
    dg.setTransform(dpr, 0, 0, dpr, 0, 0);
    dg.clearRect(0, 0, W, H);
    // cassette shell
    const cw = Math.min(W - 16, 230), ch = Math.min(H - 30, cw * 0.58), cx = 8, cy = 8;
    dg.fillStyle = "#4a3a2c"; dg.beginPath(); dg.roundRect(cx, cy, cw, ch, 6); dg.fill();
    dg.strokeStyle = "#2c2118"; dg.lineWidth = 1.5; dg.stroke();
    dg.fillStyle = "#e9dfc4"; dg.beginPath(); dg.roundRect(cx + 8, cy + 6, cw - 16, ch * 0.24, 3); dg.fill();
    dg.fillStyle = "#c8102e"; dg.fillRect(cx + 8, cy + 6 + ch * 0.24 - 4, cw - 16, 3);
    labelBox = [cx + 8, cy + 6, cw - 16, ch * 0.24];
    dg.fillStyle = "#2b2219"; dg.font = "italic 600 11px Georgia, 'Times New Roman', serif"; dg.textAlign = "left";
    dg.fillText(tapeName, cx + 14, cy + 6 + ch * 0.16);
    dg.font = "bold 8px ui-monospace, monospace"; dg.textAlign = "right"; dg.fillStyle = "#6b5236";
    dg.fillText(take ? fmtT(take.duration) : "C-60", cx + cw - 14, cy + 6 + ch * 0.16);
    // window with reels
    const wy = cy + ch * 0.38, wh = ch * 0.44, wx = cx + cw * 0.14, ww = cw * 0.72;
    dg.fillStyle = "#1e1610"; dg.beginPath(); dg.roundRect(wx, wy, ww, wh, wh / 2); dg.fill();
    const frac = take ? Math.min(1, pos / take.duration) : state === "rec" ? Math.min(1, (now - recStart) / 600000) : 0;
    const rMax = wh * 0.46, rMin = wh * 0.2, rl = rMin + (rMax - rMin) * Math.sqrt(1 - frac), rr = rMin + (rMax - rMin) * Math.sqrt(frac);
    if (state === "play") spin += dt * rate * dir * 4;
    else if (state === "rec") spin += dt * 4;
    else if (state === "rew") spin -= dt * rewRate(now) * 4;
    [[wx + wh / 2, rl, 1], [wx + ww - wh / 2, rr, 1.3]].forEach(([x, r, f]) => {
      const y = wy + wh / 2;
      dg.fillStyle = "#4a3a2a"; dg.beginPath(); dg.arc(x, y, r, 0, 2 * Math.PI); dg.fill();
      dg.fillStyle = "#e9e5da"; dg.beginPath(); dg.arc(x, y, rMin * 0.8, 0, 2 * Math.PI); dg.fill();
      dg.strokeStyle = "#555"; dg.lineWidth = 2;
      for (let k = 0; k < 6; k++) { const a = spin * f * (rMax / r) + (k * Math.PI) / 3; dg.beginPath(); dg.moveTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3); dg.lineTo(x + Math.cos(a) * rMin * 0.7, y + Math.sin(a) * rMin * 0.7); dg.stroke(); }
    });
    // counter
    const lcdX = cx + cw + 10, lcdW0 = W - lcdX - 8, lcdW = lcdW0 - 30;
    dg.fillStyle = "#2a1d12"; dg.beginPath(); dg.roundRect(lcdX, cy, lcdW, 26, 3); dg.fill();
    const lx = lcdX + lcdW + 8, ly = cy + 3, ls = 20;
    dg.fillStyle = "#2a1d12"; dg.fillRect(lx - 2, ly - 2, ls + 4, ls + 4);
    dg.save(); if (state === "rec") { dg.shadowColor = "rgba(255,60,30,0.9)"; dg.shadowBlur = 12; }
    const lg = dg.createLinearGradient(0, ly, 0, ly + ls);
    if (state === "rec") { lg.addColorStop(0, "#ff8a6a"); lg.addColorStop(1, "#d6230f"); } else { lg.addColorStop(0, "#6e2a1c"); lg.addColorStop(1, "#4a1a10"); }
    dg.fillStyle = lg; dg.fillRect(lx, ly, ls, ls); dg.restore();
    dg.fillStyle = "rgba(255,255,255,0.25)"; dg.fillRect(lx + 2, ly + 2, ls - 4, 4);
    dg.save(); dg.shadowColor = state === "rec" ? "rgba(255,90,60,0.8)" : "rgba(255,170,60,0.8)"; dg.shadowBlur = 8;
    dg.fillStyle = state === "rec" ? "#ff6a4d" : "#ffb347"; dg.font = "bold 14px ui-monospace, monospace"; dg.textAlign = "center";
    dg.fillText(state === "rec" ? fmtT((now - recStart) / 1000) : fmtT(pos), lcdX + lcdW / 2, cy + 18); dg.restore();
    // VU: input while recording, the tape while playing; a backlit amber meter with a red zone
    (state === "play" || state === "rew" || monitor ? outA : inA).getFloatTimeDomainData(tdA);
    let pk = 0; for (const x of tdA) pk = Math.max(pk, Math.abs(x));
    const lv = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 24) / 27));
    vu += (lv - vu) * (lv > vu ? 0.35 : 0.12);
    const bx = lcdX, by = cy + 34, bw = lcdW0, bh = cy + ch - by;
    dg.fillStyle = "#2a1d12"; dg.beginPath(); dg.roundRect(bx, by, bw, bh, 4); dg.fill();
    const glow = dg.createRadialGradient(bx + bw / 2, by + bh * 0.95, 4, bx + bw / 2, by + bh * 0.7, bw * 0.75);
    glow.addColorStop(0, "#ffd27a"); glow.addColorStop(0.55, "#f2a03c"); glow.addColorStop(1, "#b9661c");
    dg.fillStyle = glow; dg.beginPath(); dg.roundRect(bx + 3, by + 3, bw - 6, bh - 6, 3); dg.fill();
    const vx = bx + bw / 2, vy = by + bh - 6, vr = Math.min(bw / 2 - 10, bh - 14);
    const ang = (t) => Math.PI + 0.35 + t * (Math.PI - 0.7);
    // scale: ticks from -20 to +3, the top end red
    dg.lineWidth = 1.2; dg.strokeStyle = "#3b2414"; dg.fillStyle = "#3b2414"; dg.font = "6px ui-monospace, monospace"; dg.textAlign = "center";
    [[-20, 0], [-10, 0.3], [-7, 0.42], [-5, 0.52], [-3, 0.63], [0, 0.8], [3, 1]].forEach(([db, t]) => {
      const a = ang(t), r0 = vr - 6, r1 = vr;
      dg.strokeStyle = db > 0 ? "#b01e10" : "#3b2414";
      dg.beginPath(); dg.moveTo(vx + Math.cos(a) * r0, vy + Math.sin(a) * r0); dg.lineTo(vx + Math.cos(a) * r1, vy + Math.sin(a) * r1); dg.stroke();
      dg.fillStyle = db > 0 ? "#b01e10" : "#3b2414"; dg.fillText(String(db), vx + Math.cos(a) * (r0 - 6), vy + Math.sin(a) * (r0 - 6) + 2);
    });
    dg.strokeStyle = "#b01e10"; dg.lineWidth = 3; dg.beginPath(); dg.arc(vx, vy, vr - 2, ang(0.8), ang(1)); dg.stroke();
    dg.fillStyle = "#3b2414"; dg.font = "bold 8px ui-monospace, monospace"; dg.fillText("VU", vx, vy - vr * 0.38);
    // needle, with a soft shadow, and its pivot
    const na = ang(vu);
    dg.save(); dg.shadowColor = "rgba(40,20,5,0.5)"; dg.shadowBlur = 3; dg.shadowOffsetY = 1;
    dg.strokeStyle = "#1a0f08"; dg.lineWidth = 1.6; dg.beginPath(); dg.moveTo(vx, vy); dg.lineTo(vx + Math.cos(na) * (vr - 2), vy + Math.sin(na) * (vr - 2)); dg.stroke(); dg.restore();
    dg.fillStyle = "#2a1d12"; dg.beginPath(); dg.arc(vx, vy, 4, Math.PI, 2 * Math.PI); dg.fill();
    // the glass: a faint reflection
    const gl = dg.createLinearGradient(0, by, 0, by + bh); gl.addColorStop(0, "rgba(255,255,255,0.22)"); gl.addColorStop(0.4, "rgba(255,255,255,0)");
    dg.fillStyle = gl; dg.beginPath(); dg.roundRect(bx + 3, by + 3, bw - 6, bh - 6, 3); dg.fill();
  })(lastT);

  // ---------- hardware MIDI: a keyboard or controller in, a synth or DAW out ----------
  const inSel = $("[data-pb-midiin]"), outSel = $("[data-pb-midiout]"), inAct = $("[data-pb-midiin-act]"), outAct = $("[data-pb-midiout-act]");
  let access = null, hwIn = null, hwOut = null;
  const flash = (el) => { el.classList.add("is-on"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("is-on"), 120); };
  async function midiAccess() {
    if (access) return access;
    if (!navigator.requestMIDIAccess) { inSel.options[0].textContent = "No MIDI in this browser"; outSel.options[0].textContent = "No MIDI in this browser"; return null; }
    try { access = await navigator.requestMIDIAccess(); } catch { inSel.options[0].textContent = "MIDI was blocked"; return null; }
    const fillDevs = () => {
      const keepI = inSel.value, keepO = outSel.value;
      inSel.replaceChildren(new Option("None", ""), ...[...access.inputs.values()].map((d) => new Option(d.name, d.id)));
      outSel.replaceChildren(new Option("None", ""), ...[...access.outputs.values()].map((d) => new Option(d.name, d.id)));
      inSel.value = keepI; outSel.value = keepO;
    };
    access.onstatechange = fillDevs; fillDevs();
    return access;
  }
  [inSel, outSel].forEach((s) => s.addEventListener("pointerdown", () => midiAccess()));
  inSel.addEventListener("change", () => {
    if (hwIn) hwIn.onmidimessage = null;
    hwIn = access && inSel.value ? access.inputs.get(inSel.value) : null;
    if (hwIn) hwIn.onmidimessage = (e) => {
      const [st, d1, d2] = e.data, cmd = st & 0xf0, ch = (st & 15) + 1;
      if (cmd === 0x90 && d2 > 0) AudioCore.midi("MIDI In", { type: "on", note: d1, vel: d2, ch });
      else if (cmd === 0x80 || cmd === 0x90) AudioCore.midi("MIDI In", { type: "off", note: d1, ch });
      else if (cmd === 0xb0) AudioCore.midi("MIDI In", { type: "cc", cc: d1, value: d2, ch });
      else return;
      flash(inAct);
    };
  });
  outSel.addEventListener("change", () => { hwOut = access && outSel.value ? access.outputs.get(outSel.value) : null; });
  AudioCore.register("MIDI In", { midiOut: true });
  AudioCore.register("MIDI Out", {
    midiIn(m) {
      if (!hwOut) return;
      const ch = Math.max(0, Math.min(15, (m.ch || 1) - 1));
      if (m.type === "on") hwOut.send([0x90 | ch, m.note & 127, (m.vel || 100) & 127]);
      else if (m.type === "off") hwOut.send([0x80 | ch, m.note & 127, 0]);
      else if (m.type === "cc") hwOut.send([0xb0 | ch, m.cc & 127, m.value & 127]);
      else if (m.type === "panic") for (let c = 0; c < 16; c++) hwOut.send([0xb0 | c, 123, 0]);
      flash(outAct);
    },
  });

  // ---------- transport ----------
  const playBtn = $("[data-pb-play]"), bpmIn = $("[data-pb-bpm]");
  playBtn.addEventListener("click", () => { AudioCore.wake(); openInstruments(); AudioCore.play(); });
  bpmIn.addEventListener("change", () => AudioCore.setBpm(+bpmIn.value || 110));
  AudioCore.onTransport((t) => { playBtn.setAttribute("aria-pressed", String(t.playing)); playBtn.textContent = t.playing ? "Stop" : "Play"; bpmIn.value = Math.round(t.bpm); });

  // ---------- windows ----------
  const wins = Object.fromEntries($$("[data-pb-win]").map((w) => [w.dataset.pbWin, w]));
  const GAP = 14;
  let z = 10;
  // default arrangement: rows of windows; a column entry stacks windows in one slot
  const ROWS = [
    [["Sequencer", 500], ["AV Color", 430], [["MIDI In", "MIDI Out", "Output"], "rest"]],
    [["Resynth", "full"]],
    [["Wind Generator", 600], ["Recorder", 400], [["Delay", "Filter"], "rest"]],
    [["Roomverb", "full"]],
  ];
  function defaultLayout() {
    const W = space.clientWidth, pos = {};
    if (W < 900) { let y = 0; for (const n of Object.keys(wins)) { pos[n] = { x: 0, y, w: W }; wins[n].style.width = W + "px"; y += wins[n].offsetHeight + GAP; } return pos; }
    let y = 0;
    for (const row of ROWS) {
      const fixed = row.reduce((s, [, w]) => s + (typeof w === "number" ? w : 0), 0), rest = W - fixed - GAP * (row.length - 1);
      let x = 0, rowH = 0;
      for (const [names, w0] of row) {
        const w = w0 === "full" ? W : w0 === "rest" ? rest : w0, list = Array.isArray(names) ? names : [names];
        let yy = y;
        for (const n of list) { wins[n].style.width = w + "px"; pos[n] = { x, y: yy, w }; yy += wins[n].offsetHeight + GAP; }
        rowH = Math.max(rowH, yy - y - GAP); x += w + GAP;
      }
      y += rowH + GAP;
    }
    return pos;
  }
  let layout = null;
  try { layout = JSON.parse(localStorage.getItem("patchbay-layout") || "null"); } catch {}
  function place(pos) {
    let bottom = 0;
    for (const [n, p] of Object.entries(pos)) {
      const w = wins[n]; if (!w) continue;
      w.style.width = p.w + "px"; w.style.left = p.x + "px"; w.style.top = p.y + "px";
    }
    for (const w of Object.values(wins)) bottom = Math.max(bottom, w.offsetTop + w.offsetHeight);
    space.style.height = bottom + GAP + "px";
    draw();
  }
  function ensureLayout() {
    if (!layout || Object.keys(wins).some((n) => !layout[n]) || space.clientWidth < 900) layout = defaultLayout();
    place(layout);
  }
  $("[data-pb-reset]").addEventListener("click", () => { localStorage.removeItem("patchbay-layout"); layout = defaultLayout(); place(layout); });
  // drag a window by its title bar
  Object.entries(wins).forEach(([n, w]) => {
    const head = w.querySelector("[data-pb-drag]");
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".pb__jack") || space.clientWidth < 900) return;
      e.preventDefault(); head.setPointerCapture(e.pointerId);
      w.style.zIndex = ++z;
      const sx = e.clientX, sy = e.clientY, ox = w.offsetLeft, oy = w.offsetTop;
      const move = (ev) => {
        const x = Math.max(0, Math.min(space.clientWidth - w.offsetWidth, Math.round((ox + ev.clientX - sx) / 10) * 10));
        const y = Math.max(0, Math.round((oy + ev.clientY - sy) / 10) * 10);
        w.style.left = x + "px"; w.style.top = y + "px";
        layout[n] = { ...layout[n], x, y };
        let bottom = 0; for (const v of Object.values(wins)) bottom = Math.max(bottom, v.offsetTop + v.offsetHeight);
        space.style.height = bottom + GAP + "px";
        draw();
      };
      const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); localStorage.setItem("patchbay-layout", JSON.stringify(layout)); };
      head.addEventListener("pointermove", move); head.addEventListener("pointerup", up);
    });
    new ResizeObserver(() => { if (layout) { let bottom = 0; for (const v of Object.values(wins)) bottom = Math.max(bottom, v.offsetTop + v.offsetHeight); space.style.height = bottom + GAP + "px"; draw(); } }).observe(w);
  });

  // ---------- cables ----------
  const COLORS = ["#ffb070", "#8fd3ff", "#b8f07a", "#ff8fb8", "#ffe27a", "#9ff0e0"];
  const MIDI_COLOR = "#c792ff";
  let cables = [], midi = [];
  const jackPos = (sel) => {
    const el = document.querySelector(sel); if (!el) return null;
    const r = el.getBoundingClientRect(), rr = space.getBoundingClientRect();
    return [r.left - rr.left + r.width / 2, r.top - rr.top + r.height / 2];
  };
  // cables leave outputs to the right and enter inputs from the left, sagging a little; the bends stay inside the workspace
  const curve = ([x1, y1], [x2, y2]) => { const W = space.clientWidth, dx = Math.min(160, Math.max(50, Math.abs(x2 - x1) * 0.45)), sag = 40 + Math.abs(x2 - x1) * 0.06, c1 = Math.min(W - 4, x1 + dx), c2 = Math.max(4, x2 - dx); return `M ${x1} ${y1} C ${c1} ${y1 + sag}, ${c2} ${y2 + sag}, ${x2} ${y2}`; };
  let temp = null;
  function draw() {
    svg.setAttribute("viewBox", `0 0 ${space.clientWidth} ${space.clientHeight}`);
    const parts = [];
    cables.forEach(([from, to], i) => {
      const a = jackPos(`[data-pb-out="${from}"]`), b = jackPos(`[data-pb-in="${to}"]`); if (!a || !b) return;
      const d = curve(a, b);
      parts.push(`<path class="pb__cable" d="${d}" stroke="${COLORS[i % COLORS.length]}"/><path class="pb__cable-hit" d="${d}" data-kind="audio" data-i="${i}"><title>${from} to ${to}</title></path>`);
    });
    midi.forEach(([from, to], i) => {
      const a = jackPos(`[data-pb-mout="${from}"]`), b = jackPos(`[data-pb-min="${to}"]`); if (!a || !b) return;
      const d = curve(a, b);
      parts.push(`<path class="pb__cable pb__cable--midi" d="${d}" stroke="${MIDI_COLOR}"/><path class="pb__cable-hit" d="${d}" data-kind="midi" data-i="${i}"><title>MIDI: ${from} to ${to}</title></path>`);
    });
    if (temp) parts.push(`<path class="pb__cable pb__cable--temp" d="${curve(temp.a, temp.b)}" stroke="${temp.kind === "midi" ? MIDI_COLOR : "#efe6cd"}"/>`);
    svg.innerHTML = parts.join("");
    const used = (attr, list, idx) => (n) => list.some((c) => c[idx] === n);
    $$("[data-pb-out]").forEach((j) => j.classList.toggle("is-used", used("", cables, 0)(j.dataset.pbOut)));
    $$("[data-pb-in]").forEach((j) => j.classList.toggle("is-used", used("", cables, 1)(j.dataset.pbIn)));
    $$("[data-pb-mout]").forEach((j) => j.classList.toggle("is-used", used("", midi, 0)(j.dataset.pbMout)));
    $$("[data-pb-min]").forEach((j) => j.classList.toggle("is-used", used("", midi, 1)(j.dataset.pbMin)));
    const live = AudioCore.modules();
    $$("[data-pb-live]").forEach((d) => d.classList.toggle("is-on", d.dataset.pbLive === "Output" || live.includes(d.dataset.pbLive)));
  }
  function apply() { AudioCore.setCables(cables, midi); draw(); }
  // cables never block the controls under them: to unplug one, click (or drag out of) the input it goes into
  const startCable = (j, kind, fromName) => (e) => {
    e.preventDefault(); e.stopPropagation(); AudioCore.wake(); openInstruments();
    const from = fromName || (kind === "midi" ? j.dataset.pbMout : j.dataset.pbOut), rr = space.getBoundingClientRect();
    temp = { kind, a: jackPos(kind === "midi" ? `[data-pb-mout="${from}"]` : `[data-pb-out="${from}"]`), b: [e.clientX - rr.left, e.clientY - rr.top] }; draw();
    // near the top or bottom of the window the page scrolls, so a cable can reach a jack that is off screen
    let lastEv = e, scrolling = 0;
    const scrollTick = () => {
      const y = lastEv.clientY, edge = 70, v = y < edge ? -(edge - y) / 3 : y > innerHeight - edge ? (y - (innerHeight - edge)) / 3 : 0;
      if (v) { window.scrollBy(0, v); const r2 = space.getBoundingClientRect(); temp.b = [lastEv.clientX - r2.left, lastEv.clientY - r2.top]; draw(); }
      scrolling = requestAnimationFrame(scrollTick);
    };
    scrolling = requestAnimationFrame(scrollTick);
    const move = (ev) => { lastEv = ev; const r2 = space.getBoundingClientRect(); temp.b = [ev.clientX - r2.left, ev.clientY - r2.top]; draw(); };
    const up = (ev) => {
      cancelAnimationFrame(scrolling);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const tgt = document.elementFromPoint(ev.clientX, ev.clientY), jack = tgt && tgt.closest(kind === "midi" ? "[data-pb-min]" : "[data-pb-in]");
      temp = null;
      if (jack) {
        const to = kind === "midi" ? jack.dataset.pbMin : jack.dataset.pbIn, list = kind === "midi" ? midi : cables;
        if (to !== from && !list.some(([f, t]) => f === from && t === to)) { list.push([from, to]); patchSel.value = "custom"; }
      }
      apply();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  $$("[data-pb-out]").forEach((j) => j.addEventListener("pointerdown", startCable(j, "audio")));
  // pulling a cable out of an input: it follows the pointer; let go on another input to move it, anywhere else to unplug
  const pullCable = (j, kind) => (e) => {
    const to = kind === "midi" ? j.dataset.pbMin : j.dataset.pbIn, list = kind === "midi" ? midi : cables;
    let i = -1;
    for (let k = list.length - 1; k >= 0; k--) if (list[k][1] === to) { i = k; break; }
    if (i < 0) return;
    const from = list.splice(i, 1)[0][0];
    apply(); patchSel.value = "custom";
    startCable(null, kind, from)(e);
  };
  $$("[data-pb-in]").forEach((j) => j.addEventListener("pointerdown", pullCable(j, "audio")));
  $$("[data-pb-min]").forEach((j) => j.addEventListener("pointerdown", pullCable(j, "midi")));
  $$("[data-pb-mout]").forEach((j) => j.addEventListener("pointerdown", startCable(j, "midi")));
  let opened = false;
  function openInstruments() {
    if (opened) return; opened = true;
    document.querySelectorAll("[data-roomverb]").forEach((r) => r.dispatchEvent(new Event("ac-open")));
  }
  document.addEventListener("pointerdown", () => { AudioCore.wake(); openInstruments(); }, { once: true });
  AudioCore.onChange(draw);
  window.addEventListener("resize", () => { if (space.clientWidth < 900 || !layout) layout = defaultLayout(); place(layout); });

  // ---------- patches ----------
  const BUILT = {
    "Sequenced Resynth": { cables: [["Recorder", "Output"], ["Resynth", "Roomverb"], ["Roomverb", "Output"], ["Wind Generator", "Output"], ["AV Color", "Output"]], midi: [["Sequencer", "Resynth"]] },
    "AV Color plays Resynth": { cables: [["Recorder", "Output"], ["Resynth", "Delay"], ["Delay", "Roomverb"], ["Roomverb", "Output"]], midi: [["AV Color", "Resynth"]], knobs: { "delay-time": 55, "delay-fb": 35, "delay-mix": 30 } },
    "Sequencer jumps AV Color": { cables: [["Recorder", "Output"], ["AV Color", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Output"]], midi: [["Sequencer", "AV Color"], ["Sequencer", "Resynth"]] },
    "Storm outside": { cables: [["Recorder", "Output"], ["Wind Generator", "Filter"], ["Filter", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Output"]], midi: [["Sequencer", "Resynth"]], knobs: { "filter-cut": 45, "filter-res": 30 } },
    "Straight out": { cables: [["Recorder", "Output"], ["Resynth", "Output"], ["Wind Generator", "Output"], ["Roomverb", "Output"], ["AV Color", "Output"]], midi: [] },
    "Record everything": { cables: [["Recorder", "Output"], ["Resynth", "Delay"], ["Delay", "Roomverb"], ["Wind Generator", "Roomverb"], ["AV Color", "Roomverb"], ["Roomverb", "Output"], ["Roomverb", "Recorder"]], midi: [["Sequencer", "Resynth"]] },
  };
  const patchSel = $("[data-pb-patch]");
  let mine = [];
  try { mine = JSON.parse(localStorage.getItem("patchbay-patches") || "[]"); } catch {}
  function fill(value) {
    const og = (label, opts) => { const g = document.createElement("optgroup"); g.label = label; g.append(...opts); return g; };
    patchSel.replaceChildren(
      og("Patches", Object.keys(BUILT).map((n) => new Option(n, "b:" + n))),
      ...(mine.length ? [og("Yours", mine.map((p) => new Option(p.name, "u:" + p.name)))] : []),
      og("\u2014", [new Option("Custom", "custom"), new Option("Save patch\u2026", "save"), ...(value && value.startsWith("u:") ? [new Option(`Delete ${value.slice(2)}`, "delete")] : [])]),
    );
    patchSel.value = value; patchSel.dataset.current = value;
  }
  function load(p) {
    cables = (p.cables || []).map((c) => c.slice()); midi = (p.midi || []).map((c) => c.slice());
    for (const [k, v] of Object.entries(p.knobs || {})) if (knobs[k]) knobs[k].set(v);
    if (p.ftype) { ftype.value = p.ftype; biq.type = p.ftype; }
    apply();
  }
  patchSel.addEventListener("change", () => {
    const v = patchSel.value, cur = patchSel.dataset.current;
    if (v.startsWith("b:")) { load(BUILT[v.slice(2)]); fill(v); return; }
    if (v.startsWith("u:")) { const p = mine.find((x) => x.name === v.slice(2)); if (p) load(p); fill(v); return; }
    if (v === "custom") return;
    patchSel.value = cur;
    if (v === "save") {
      const name = (prompt("Patch name", cur && cur.startsWith("u:") ? cur.slice(2) : "") || "").trim();
      if (!name) return;
      const p = { name, cables: cables.map((c) => c.slice()), midi: midi.map((c) => c.slice()), knobs: { ...val }, ftype: ftype.value };
      const at = mine.findIndex((x) => x.name === name);
      if (at >= 0) mine[at] = p; else mine.push(p);
      localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("u:" + name);
    } else if (v === "delete" && cur.startsWith("u:")) {
      if (!confirm(`Delete the patch "${cur.slice(2)}"?`)) return;
      mine = mine.filter((x) => x.name !== cur.slice(2)); localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("b:Sequenced Resynth");
    }
  });

  // ---------- output meter ----------
  const mc = $("[data-pb-meter]"), mg = mc.getContext("2d"), td = new Float32Array(1024);
  let lv = 0;
  (function meter() {
    requestAnimationFrame(meter);
    meterA.getFloatTimeDomainData(td);
    let pk = 0; for (const v of td) pk = Math.max(pk, Math.abs(v));
    const x = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 48) / 48));
    lv = x > lv ? x : lv * 0.92 + x * 0.08;
    const W = (mc.width = mc.clientWidth * 2), H = (mc.height = mc.clientHeight * 2);
    mg.fillStyle = "rgba(255,255,255,0.06)"; mg.fillRect(0, 0, W, H);
    const g = mg.createLinearGradient(0, H, 0, 0); g.addColorStop(0, "#2ecc71"); g.addColorStop(0.75, "#f1c40f"); g.addColorStop(0.95, "#ff4d4d");
    mg.fillStyle = g; mg.fillRect(0, H * (1 - lv), W, H * lv);
  })();

  fill("b:Sequenced Resynth");
  load(BUILT["Sequenced Resynth"]);
  // lay out once the panels inside have their sizes
  requestAnimationFrame(() => requestAnimationFrame(ensureLayout));
});
