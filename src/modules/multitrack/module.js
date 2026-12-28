// Tape modules on the patch bay. Multitrack: a cassette deck after the old four-track portastudios. It starts
// with four tracks and more can be added. Each track has its own input and output jacks, a record arm,
// high and low shelving EQ, a one-knob compressor, pan, a fader, mute and solo. The deck runs all of them
// at once: varispeed (a take recorded slow plays back high), wow and flutter, drive, hiss, reverse and a
// real rewind. Patching a track's output jack takes it off the mix (a direct out). The Recorder's own
// input feeds any armed track that has no cable of its own.
// Cassette: the same deck with one track and no strips, a tape recorder and tape-colour insert on its own.
// Each deck has settings of its own (the gear in its title bar): look (dark or cream), tape type (normal,
// chrome, metal: how hard it saturates and how bright it is), noise reduction (less hiss, a softer top),
// count-in bars, click level and pre-roll (with a region set, recording starts that far before the In point).
// Digital extras: undo, bounce to a new track, sync with the patch bay transport, overdub (layer onto a
// track instead of replacing it), a count-in and a click at the transport tempo, a loop region (in and out
// points; recording inside a region punches in and out there), a send per track to its own jack, a WAV
// of the mix on eject, and the tape is kept in this browser.
// Takes are captured sample-accurately by an AudioWorklet (public/tape/tape-cap.js) so overdubs line up.
let tapeCapReady = null; // the capture processor can only be registered once per audio context
function tapeCapLoad(base) { return tapeCapReady || (tapeCapReady = AudioCore.ctx().audioWorklet.addModule(base + "tape-cap.js")); }
function initTape(root, instName) {
  const NAME = instName || (root.closest("[data-pb-win]") || { dataset: {} }).dataset.pbWin || "Multitrack";
  const CASSETTE = root.dataset.tapeMode === "cassette";
  const ctx = AudioCore.ctx(), SR = ctx.sampleRate;
  const $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
  const REW = 9, UNDO_DEPTH = 8, TRACK_COLORS = ["#d9452b", "#f0b429", "#3fa463", "#3878c7"];
  const PAL = {
    dark: { shell: "#2b2a27", edge: "#0d0c0b", label: "#ece4d2", stripes: true, win: "#0e0d0c", reel: "#4a3c31", hub: "#d9d3c4", box: "#0e0d0c", bar: "#4a4640" },
    cream: { shell: "#4a3a2c", edge: "#2c2118", label: "#e9dfc4", stripes: false, win: "#1e1610", reel: "#6b5a48", hub: "#f3ead2", box: "#2a1d12", bar: "#6b5a48" },
  };
  const pal = () => (root.closest(".tape-cream") ? PAL.cream : PAL.dark);

  // ---------- master: the mix through the tape ----------
  const mainIn = ctx.createGain(), mix = ctx.createGain(), duck = ctx.createGain();
  const tShape = ctx.createWaveShaper(), tLp = ctx.createBiquadFilter(), tHp = ctx.createBiquadFilter(), tGain = ctx.createGain(), mOut = ctx.createGain(), tOut = ctx.createGain();
  tLp.type = "lowpass"; tLp.Q.value = 0.5; tHp.type = "highpass"; tHp.frequency.value = 45; tShape.oversample = "4x"; tGain.gain.value = 0.9;
  // like a real machine: the record EQ lifts the highs before the tape (so they saturate first) and the
  // playback EQ puts them back; a head bump in the lows and a top end that both follow the tape speed
  const tPre = ctx.createBiquadFilter(), tDe = ctx.createBiquadFilter(), tBump = ctx.createBiquadFilter();
  tPre.type = tDe.type = "highshelf"; tPre.frequency.value = tDe.frequency.value = 3000; tPre.gain.value = 6; tDe.gain.value = -6;
  tBump.type = "peaking"; tBump.Q.value = 1.1; tBump.gain.value = 2.5;
  // 12 dB of room before the tape's curve (a shaper clips hard past full scale): in at a quarter, a curve for four times the range
  const tRoom = ctx.createGain(); tRoom.gain.value = 1 / 4;
  mix.connect(duck).connect(tPre).connect(tRoom).connect(tShape).connect(tDe).connect(tBump).connect(tLp).connect(tHp).connect(tGain).connect(mOut);
  const deckOut = AudioCore.safe(ctx, mOut, "2x"); deckOut.connect(tOut); // the deck never passes full scale
  const nb = ctx.createBuffer(1, SR * 2, SR), nd = nb.getChannelData(0);
  for (let i = 0, y = 0; i < nd.length; i++) { const w = Math.random() * 2 - 1; y = 0.6 * y + 0.4 * w; nd[i] = (w - y) * 0.5; } // hiss: brighter than white
  const hissG = ctx.createGain(); hissG.gain.value = 0; hissG.connect(mOut);
  const hissSrc = ctx.createBufferSource(); hissSrc.buffer = nb; hissSrc.loop = true; hissSrc.connect(hissG); hissSrc.start();
  const wowO = ctx.createOscillator(), wowG = ctx.createGain(), flutO = ctx.createOscillator(), flutG = ctx.createGain();
  wowO.frequency.value = 0.55; flutO.frequency.value = 7.3; wowO.connect(wowG); flutO.connect(flutG); wowO.start(); flutO.start();
  // and a slow random drift on top of the wow, so the speed never wobbles like a clock
  const dnb = ctx.createBuffer(1, SR * 4, SR), dnd = dnb.getChannelData(0);
  for (let i = 0; i < dnd.length; i++) dnd[i] = Math.random() * 2 - 1;
  const driftS = ctx.createBufferSource(), driftF1 = ctx.createBiquadFilter(), driftF2 = ctx.createBiquadFilter(), driftG = ctx.createGain();
  driftS.buffer = dnb; driftS.loop = true; driftF1.type = driftF2.type = "lowpass"; driftF1.frequency.value = driftF2.frequency.value = 1.5; driftG.gain.value = 0;
  driftS.connect(driftF1).connect(driftF2).connect(driftG); driftS.start();
  // the meters read nodes inside the deck: the router disconnects everything leaving a registered output
  const outA = ctx.createAnalyser(); outA.fftSize = 1024; mOut.connect(outA);
  const sink = ctx.createGain(); sink.gain.value = 0; sink.connect(ctx.destination);
  AudioCore.register(NAME, { in: mainIn, out: tOut });
  // the sends: a bus with a jack of its own (Multitrack only)
  const sendBus = CASSETTE ? null : ctx.createGain(), sendOut = CASSETTE ? null : ctx.createGain();
  if (sendBus) { sendBus.connect(sendOut); AudioCore.register(NAME + " Send", { out: sendOut }); }

  // ---------- capture worklet ----------
  const capLoad = () => tapeCapLoad(root.dataset.tape);

  // ---------- state ----------
  const tape = { speed: 50, wow: 25, drive: 30, hiss: 15 };
  let overdub = false, countIn = false, clickOn = false, region = null;
  const opts = { look: "dark", tapeType: "normal", nr: "off", countBars: 1, clickLevel: 60, preroll: 0, latency: "off" };
  const TAPE_TYPE = { normal: { k: 1, hf: 0 }, chrome: { k: 0.8, hf: 2500 }, metal: { k: 0.6, hf: 4500 } };
  const NR = { off: { hiss: 1, hf: 0 }, b: { hiss: 0.35, hf: -1500 }, c: { hiss: 0.15, hf: -2500 } };
  let restored = false, tracks = [], state = "stop", pos = 0, dir = 1, loop = false, monitor = false, sync = false, rate = 1;
  let srcs = [], startT = 0, startPos = 0, rec = null, undo = [], tapeName = localStorage.getItem("patchbay-tape-name:" + NAME) || "Side A";
  const tn = (i) => `${NAME} T${i}`, name = (t) => tn(tracks.indexOf(t) + 1);
  const cablesNow = () => AudioCore.cables() || [];
  const lenS = () => tracks.reduce((m, t) => Math.max(m, t.len), 0);
  const dB = (d) => Math.pow(10, d / 20);

  // ---------- a channel strip (also built in the offline context for bounces and the WAV) ----------
  // the strip compressor runs in its own worklet (dsp/comp.js: RMS, soft knee, program-dependent
  // release); the browser's compressor stands in where that can't load
  const dspBase = () => (document.querySelector("[data-pb-space]") || { dataset: {} }).dataset.dsp || "/dsp/";
  const compLoad = (c) => (c.__comp = c.__comp || c.audioWorklet.addModule(dspBase() + "comp.js").then(() => true, () => false));
  let compOK = false;
  if (ctx.audioWorklet) compLoad(ctx).then((ok) => { compOK = ok; if (ok) tracks.forEach((t) => upgradeComp(t.n, ctx)); });
  function upgradeComp(n, c) {
    if (n.wk) return;
    n.wk = new AudioWorkletNode(c, "pb-comp", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    n.wkOn = null; routeComp(n, !!(n.set && n.set.comp > 0));
    if (n.set) stripSet(n, n.set, false);
  }
  // with Comp at zero the compressor is taken out of the strip altogether (no work on the audio thread); it goes
  // back in as soon as the knob moves, and comes out again a moment after it returns to zero (once it has let go)
  function routeComp(n, on) {
    if (!n.wk || n.wkOn === on) return;
    n.wkOn = on;
    try { n.lo.disconnect(); } catch {}
    try { n.wk.disconnect(); } catch {}
    if (on) n.lo.connect(n.wk).connect(n.fader); else n.lo.connect(n.fader);
  }
  function stripNodes(c, useWk) {
    const n = { hi: c.createBiquadFilter(), lo: c.createBiquadFilter(), comp: c.createDynamicsCompressor(), makeup: c.createGain(), fader: c.createGain(), pan: c.createStereoPanner() };
    n.hi.type = "highshelf"; n.hi.frequency.value = 6000; n.lo.type = "lowshelf"; n.lo.frequency.value = 120;
    n.comp.knee.value = 12; n.comp.attack.value = 0.005; n.comp.release.value = 0.15;
    n.hi.connect(n.lo).connect(n.comp).connect(n.makeup).connect(n.fader).connect(n.pan);
    if (useWk) upgradeComp(n, c);
    return n;
  }
  function stripSet(n, s, smooth) {
    const put = (p, v) => (smooth ? p.setTargetAtTime(v, ctx.currentTime, 0.02) : (p.value = v));
    const c = s.comp / 100, ratio = 1 + c * 7;
    n.set = s;
    put(n.hi.gain, ((s.hi - 50) / 50) * 12); put(n.lo.gain, ((s.lo - 50) / 50) * 12);
    if (n.wk) {
      n.wk.parameters.get("amount").setValueAtTime(c, n.wk.context.currentTime);
      clearTimeout(n.offT);
      if (c > 0) routeComp(n, true); else if (n.wkOn) n.offT = setTimeout(() => routeComp(n, false), 1500);
    }
    n.comp.threshold.value = -c * 36; n.comp.ratio.value = ratio;
    put(n.makeup.gain, dB(c * 36 * (1 - 1 / ratio) * 0.5));
    put(n.fader.gain, Math.pow(s.vol / 75, 2));
    put(n.pan.pan, (s.pan - 50) / 50);
  }

  function makeTrack(set = {}) {
    const t = { l: null, r: null, len: 0, ver: 0, cache: {}, peaks: null, cap: null, set: { hi: 50, lo: 50, comp: 0, pan: 50, vol: 75, send: 0, mute: false, solo: false, arm: false, ...set } };
    t.inNode = ctx.createGain(); t.busSend = ctx.createGain(); t.busSend.gain.value = 0; mainIn.connect(t.busSend);
    t.inSum = ctx.createGain(); t.inNode.connect(t.inSum); t.busSend.connect(t.inSum);
    t.monGate = ctx.createGain(); t.monGate.gain.value = 0; t.play = ctx.createGain();
    t.n = stripNodes(ctx, compOK); t.inSum.connect(t.monGate).connect(t.n.hi); t.play.connect(t.n.hi);
    t.gate = ctx.createGain(); t.n.pan.connect(t.gate);
    t.sendG = ctx.createGain(); t.sendG.gain.value = 0; t.gate.connect(t.sendG); if (sendBus) t.sendG.connect(sendBus);
    t.mixSend = ctx.createGain(); t.gate.connect(t.mixSend).connect(mix);
    t.out = ctx.createGain(); t.gate.connect(t.out);
    const pair = (node) => { const sp = ctx.createChannelSplitter(2), a = [ctx.createAnalyser(), ctx.createAnalyser()]; a.forEach((x, i) => { x.fftSize = 512; sp.connect(x, i); }); node.connect(sp); return a; };
    t.ana = pair(t.n.pan); t.inAna = pair(t.inSum);
    return t;
  }
  // ---------- a track's own input: a device (stereo, left or right) instead of the deck's main input ----------
  // Streams are opened once per device and shared by the tracks that use it.
  const devStreams = new Map();
  async function devSource(id) {
    if (devStreams.has(id)) return devStreams.get(id);
    const p = navigator.mediaDevices.getUserMedia({ audio: { deviceId: id === "default" ? undefined : { exact: id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } })
      .then((stream) => ({ stream, src: ctx.createMediaStreamSource(stream) }));
    devStreams.set(id, p);
    try { return await p; } catch (e) { devStreams.delete(id); throw e; }
  }
  async function setSource(t, src) {
    if (t.srcNodes) { t.srcNodes.forEach((n) => { try { n.disconnect(); } catch {} }); t.srcNodes = null; }
    t.set.src = src || "";
    applyTrack(t);
    if (!src) return;
    const [id, mode] = src.split("|");
    try {
      const { src: node } = await devSource(id);
      if (t.set.src !== src) return;
      if (mode === "st") { const g = ctx.createGain(); node.connect(g).connect(t.inNode); t.srcNodes = [g]; }
      else { const sp = ctx.createChannelSplitter(2), g = ctx.createGain(); node.connect(sp); sp.connect(g, mode === "r" ? 1 : 0); g.connect(t.inNode); t.srcNodes = [sp, g]; }
      // a mono device has no right channel: take its only one
      if (mode === "r" && node.channelCount < 2) { t.srcNodes[0].disconnect(); node.connect(t.srcNodes[1]); }
    } catch { t.set.src = ""; applyTrack(t); renderStrips(); }
  }
  const srcLabel = (src) => { if (!src) return "Main"; const [id, mode] = src.split("|"), d = devList.find((x) => x.deviceId === id); const nm = id === "default" ? "Default" : d ? d.label || "Input" : "Input"; return nm.replace(/\s*\(.*?\)\s*/g, " ").trim() + (mode === "l" ? " L" : mode === "r" ? " R" : ""); };
  let devList = [];
  async function listDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    let list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
    // names appear once the page may use the microphone
    if (list.length && !list.some((d) => d.label)) { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((x) => x.stop()); list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput"); } catch {} }
    return (devList = list.filter((d) => d.deviceId));
  }
  // the picker: a list of push buttons under the track's IN button
  const inPop = document.createElement("div"); inPop.className = "mt__inpop"; inPop.hidden = true; root.append(inPop);
  let inFor = null;
  async function openInPop(t, btn) {
    inFor = t; inPop.hidden = false; inPop.innerHTML = '<span class="mt__inpop-wait">\u2026</span>';
    const r = btn.getBoundingClientRect(), rr = root.getBoundingClientRect();
    inPop.style.left = r.left - rr.left + "px"; inPop.style.top = r.bottom - rr.top + 4 + "px";
    const list = await listDevices(); if (inFor !== t) return;
    const b = (v, label) => `<button type="button" data-src="${v}" aria-pressed="${(t.set.src || "") === v}">${label}</button>`;
    inPop.innerHTML = b("", "Main input") + list.map((d) => { const nm = (d.deviceId === "default" ? "Default" : d.label || "Input").replace(/\s*\(.*?\)\s*/g, " ").trim(); return `<div class="mt__inpop-dev"><span>${nm}</span>${b(d.deviceId + "|st", "Stereo")}${b(d.deviceId + "|l", "L")}${b(d.deviceId + "|r", "R")}</div>`; }).join("");
  }
  inPop.addEventListener("click", (e) => { const b = e.target.closest("[data-src]"); if (!b || !inFor) return; AudioCore.wake(); const t = inFor; inPop.hidden = true; inFor = null; setSource(t, b.dataset.src).then(() => { renderStrips(); saveSet(); }); renderStrips(); saveSet(); });
  document.addEventListener("pointerdown", (e) => { if (!inPop.hidden && !e.target.closest(".mt__inpop, [data-mt-in]")) { inPop.hidden = true; inFor = null; } });
  function dropTrack(t) {
    if (t.srcNodes) t.srcNodes.forEach((n) => { try { n.disconnect(); } catch {} });
    try { mainIn.disconnect(t.busSend); } catch {}
    try { t.sendG.disconnect(); } catch {}
    try { t.out.disconnect(); t.mixSend.disconnect(); t.inSum.disconnect(); } catch {}
    if (t.cap) { t.cap.port.onmessage = null; t.cap.disconnect(); }
  }
  function applyTrack(t) {
    const s = t.set, now = ctx.currentTime, anySolo = tracks.some((x) => x.set.solo), nm = name(t), cs = cablesNow();
    stripSet(t.n, s, true);
    const audible = !s.mute && (!anySolo || s.solo), direct = cs.some(([f]) => f === nm), ownIn = !!s.src || cs.some(([, to]) => to === nm);
    t.gate.gain.setTargetAtTime(audible ? 1 : 0, now, 0.01);
    t.mixSend.gain.setTargetAtTime(direct ? 0 : 1, now, 0.01);
    t.busSend.gain.setTargetAtTime(s.arm && !ownIn ? 1 : 0, now, 0.01);
    t.monGate.gain.setTargetAtTime(s.arm && monitor ? 1 : 0, now, 0.01);
    // an armed track goes quiet while recording over it, unless overdubbing (then you hear what you play on)
    t.play.gain.setTargetAtTime(s.arm && state === "rec" && !overdub ? 0 : 1, now, 0.01);
    t.sendG.gain.setTargetAtTime(Math.pow((s.send || 0) / 100, 2), now, 0.02);
  }
  const applyAll = () => tracks.forEach(applyTrack);
  function registerAll(extra = 0) {
    if (CASSETTE) return;
    tracks.forEach((t) => AudioCore.register(name(t), { in: t.inNode, out: t.out }));
    for (let i = tracks.length; i < tracks.length + extra; i++) AudioCore.unregister(tn(i + 1));
  }
  AudioCore.onChange(applyAll);

  function applyTape() {
    rate = 0.5 + tape.speed / 100;
    const w = tape.wow / 100;
    const now = ctx.currentTime, ease = (prm, v) => prm.setTargetAtTime(v, now, 0.05);
    ease(wowG.gain, rate * 0.006 * w); ease(flutG.gain, rate * 0.0025 * w); ease(driftG.gain, rate * 0.6 * w);
    ease(tBump.frequency, 90 * rate);
    hissG.gain.setTargetAtTime(Math.pow(tape.hiss / 100, 2) * 0.05 * NR[opts.nr].hiss * (state === "play" || state === "rec" || monitor ? 1 : 0), ctx.currentTime, 0.03);
    ease(tLp.frequency, Math.max(2500, (7000 + (1 - tape.drive / 100) * 6000 + TAPE_TYPE[opts.tapeType].hf + NR[opts.nr].hf) * (0.55 + 0.45 * rate)));
    duck.gain.setTargetAtTime(state === "rew" ? 0.3 : 1, ctx.currentTime, 0.02);
    tShape.curve = driveCurve(tape.drive * TAPE_TYPE[opts.tapeType].k);
    // stopped and not monitoring, nothing reaches the tape: its saturation (4x oversampled) is taken out of the
    // path so the audio thread does no work for it, and put back the moment the deck plays, records or monitors
    const live = state !== "stop" || monitor;
    if (live !== tapeLive) { tapeLive = live; try { tRoom.disconnect(); } catch {} try { tShape.disconnect(); } catch {} if (live) tRoom.connect(tShape).connect(tDe); }
  }
  let tapeLive = true;
  function driveCurve(d) {
    const k = 1 + (d / 100) * 6, n = 4096, c = new Float32Array(n);
    // the asymmetric term is held to the nominal range, so far past it the curve stays monotonic
    // scaled for unity gain at normal levels (the slope at zero is k): Drive bends the peaks and adds harmonics, it
    // doesn't make everything louder (it used to: scaled for full scale, normal levels came out up to k times louder)
    const f = (x) => { const u = Math.max(-1.2, Math.min(1.2, x)); return Math.tanh(k * (x + 0.08 * u * u)) / k; };
    for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 4; c[i] = f(x); }
    return c;
  }

  // ---------- tape data ----------
  function buf(t, L, reverse) {
    const key = `${t.ver}:${L}:${reverse ? 1 : 0}`;
    if (t.cache.key === key) return t.cache.b;
    const b = ctx.createBuffer(2, Math.max(1, L), SR), l = b.getChannelData(0), r = b.getChannelData(1), n = Math.min(t.len, L);
    if (reverse) { for (let i = 0; i < n; i++) { l[L - 1 - i] = t.l[i]; r[L - 1 - i] = t.r[i]; } }
    else { l.set(t.l.subarray(0, n)); r.set(t.r.subarray(0, n)); }
    t.cache = { key, b };
    return b;
  }
  // writes never change an array in place, so undo can keep references instead of copies
  function write(t, at, l, r) {
    const n = Math.max(t.len, at + l.length), nl = new Float32Array(n), nr = new Float32Array(n);
    if (t.len) { nl.set(t.l.subarray(0, t.len)); nr.set(t.r.subarray(0, t.len)); }
    nl.set(l, at); nr.set(r, at);
    t.l = nl; t.r = nr; t.len = n; t.ver++;
  }
  // overdub: the new pass is added to what is there
  function writeMix(t, at, l, r) {
    const n = Math.max(t.len, at + l.length), nl = new Float32Array(n), nr = new Float32Array(n);
    if (t.len) { nl.set(t.l.subarray(0, t.len)); nr.set(t.r.subarray(0, t.len)); }
    for (let i = 0; i < l.length; i++) { nl[at + i] += l[i]; nr[at + i] += r[i]; }
    t.l = nl; t.r = nr; t.len = n; t.ver++;
  }
  const resample = (x, f) => {
    const n = Math.round(x.length * f), y = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = i / f, j = Math.floor(p), a = p - j; y[i] = (x[j] || 0) * (1 - a) + (x[j + 1] || 0) * a; }
    return y;
  };
  const snapshot = () => tracks.map((t) => ({ l: t.l, r: t.r, len: t.len, set: { ...t.set } }));
  const pushUndo = () => { undo.push(snapshot()); if (undo.length > UNDO_DEPTH) undo.shift(); };
  function restore(snap) {
    while (tracks.length > snap.length) dropTrack(tracks.pop());
    while (tracks.length < snap.length) tracks.push(makeTrack());
    snap.forEach((s, i) => { const t = tracks[i]; t.l = s.l; t.r = s.r; t.len = s.len; t.set = { ...s.set }; t.ver++; });
  }

  // ---------- transport ----------
  const rewDist = (dt) => (dt < 0.5 ? 1.5 * dt + ((REW - 1.5) * dt * dt) / 1 : 0.75 + (REW - 1.5) * 0.25 + REW * (dt - 0.5));
  // the stretch Loop goes round: the region if one is set, else the whole tape
  const loopSpan = (Ls) => (region && region.b > region.a + 0.05 && region.a < Ls ? [region.a, Math.min(region.b, Ls)] : [0, Ls]);
  function curPos() {
    const now = ctx.currentTime, Ls = lenS() / SR;
    if (state === "play" || state === "rec") {
      let p = startPos + dir * Math.max(0, now - startT) * rate;
      if (state === "play" && loop && Ls > 0) { const [A, B] = loopSpan(Ls), L = B - A; p = A + ((((p - A) % L) + L) % L); }
      return Math.max(0, p);
    }
    if (state === "rew") return Math.max(0, startPos - rewDist(Math.max(0, now - startT)));
    return pos;
  }
  function stopSources() { srcs.forEach((s) => { try { s.stop(); } catch {} s.disconnect(); }); srcs = []; }
  function startSources(when, from, direction, rew) {
    stopSources();
    const L = lenS(), Ls = L / SR;
    if (!L) return;
    for (const t of tracks) {
      if (!t.len) continue;
      const s = ctx.createBufferSource(); s.buffer = buf(t, L, direction < 0);
      s.loop = loop && !rew && state === "play";
      if (s.loop) { const [A, B] = loopSpan(Ls); s.loopStart = direction > 0 ? A : Ls - B; s.loopEnd = direction > 0 ? B : Ls - A; }
      if (rew) { s.playbackRate.setValueAtTime(1.5, when); s.playbackRate.linearRampToValueAtTime(REW, when + 0.5); }
      else { s.playbackRate.value = rate; wowG.connect(s.playbackRate); flutG.connect(s.playbackRate); driftG.connect(s.playbackRate); }
      s.connect(t.play);
      const off = direction > 0 ? from : Ls - from;
      if (off >= Ls - 1e-3 && !s.loop) continue;
      s.start(when, Math.max(0, Math.min(off, Ls - 1e-3)));
      srcs.push(s);
    }
    clicked.clear();
  }
  function setState(s) {
    state = s;
    keys.rec.setAttribute("aria-pressed", String(s === "rec")); keys.play.setAttribute("aria-pressed", String(s === "play")); keys.rew.setAttribute("aria-pressed", String(s === "rew"));
    applyTape(); applyAll();
  }
  let syncing = false;
  const syncTransport = (on) => { if (!sync || syncing) return; syncing = true; if (AudioCore.transport().playing !== on) AudioCore.play(on); syncing = false; };
  function play(from = curPos()) {
    const Ls = lenS() / SR;
    if (!Ls) return;
    if (dir > 0 && from >= Ls - 0.05) from = 0;
    if (dir < 0 && from <= 0.05) from = Ls;
    if (loop) { const [A, B] = loopSpan(Ls); if (from < A || from > B - 0.02) from = dir > 0 ? A : B; }
    const when = ctx.currentTime + 0.03;
    state = "play"; startSources(when, from, dir, false); startT = when; startPos = from;
    setState("play"); syncTransport(true);
  }
  function stop() {
    if (state === "rec") return stopRec();
    pos = curPos(); stopSources(); setState("stop"); syncTransport(false);
  }
  function rewind() {
    if (state === "rec") return;
    if (state === "rew") return stop();
    const from = curPos(); pos = from; stopSources();
    if (from <= 0.02 || !lenS()) { pos = 0; setState("stop"); return; }
    const when = ctx.currentTime + 0.02;
    startSources(when, from, -1, true); startT = when; startPos = from;
    setState("rew"); syncTransport(false);
  }
  async function record() {
    await AudioCore.wake(); await capLoad();
    if (state === "rec") return stopRec();
    if (!tracks.some((t) => t.set.arm)) { (tracks.find((t) => !t.len) || addTrack()).set.arm = true; renderStrips(); }
    const armed = tracks.filter((t) => t.set.arm);
    for (const t of armed) if (!t.cap) { t.cap = new AudioWorkletNode(ctx, "tape-cap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] }); t.inSum.connect(t.cap); t.cap.connect(sink); }
    // a bar of clicks first, if Count-in is on
    const beat = 60 / AudioCore.transport().bpm, beats = countIn ? 4 * opts.countBars : 0, pre = beats * beat;
    // pre-roll: from a stop with a region set, start a little before the In point (the take punches in there)
    if (state !== "play" && opts.preroll && region && region.b > region.a + 0.05 && dir > 0) pos = Math.max(0, region.a - opts.preroll);
    const from = state === "play" ? curPos() + dir * (0.06 + pre) * rate : pos, when = ctx.currentTime + 0.06 + pre, frame = Math.round(when * SR);
    for (let i = 0; i < beats; i++) blip(when - pre + i * beat, i % 4 === 0);
    if (dir < 0 && from <= 0.05) return;
    rec = { latency: opts.latency === "on" ? +(localStorage.getItem("patchbay-latency") || 0) : 0, from, dir, rate, frame, overdub, region: region && region.b > region.a + 0.05 ? { ...region } : null, takes: armed.map((t) => ({ t, chunks: [] })) };
    for (const k of rec.takes) { k.t.cap.port.onmessage = (e) => k.chunks.push(e.data); k.t.cap.port.postMessage(frame); }
    state = "rec"; startSources(when, from, dir, false); startT = when; startPos = from;
    setState("rec"); syncTransport(true);
  }
  function stopRec() {
    const r = rec, end = Math.round(ctx.currentTime * SR);
    pos = curPos(); rec = null; stopSources();
    for (const k of r.takes) k.t.cap.port.postMessage(Infinity);
    setState("stop"); syncTransport(false);
    // the last blocks are still on their way from the audio thread
    setTimeout(() => {
      pushUndo();
      for (const k of r.takes) {
        const n = end - r.frame; if (n <= 0) continue;
        let l = new Float32Array(n), rr = new Float32Array(n);
        for (const c of k.chunks) { const o = c.t - r.frame; for (let i = 0; i < c.l.length; i++) { const j = o + i; if (j >= 0 && j < n) { l[j] = c.l[i]; rr[j] = c.r[i]; } } }
        // at varispeed the take goes onto the tape stretched, so it plays back pitched at normal speed
        if (Math.abs(r.rate - 1) > 1e-3) { l = resample(l, r.rate); rr = resample(rr, r.rate); }
        if (r.dir < 0) { l.reverse(); rr.reverse(); }
        let at = Math.round(r.from * SR) - (r.dir < 0 ? l.length : 0);
        // takes from a microphone or interface arrive late by the round trip Audio In measured: move them back
        if (r.latency) at -= Math.round((r.latency / 1000) * SR * r.rate);
        if (at < 0) { l = l.subarray(-at); rr = rr.subarray(-at); at = 0; }
        // with a region set, only what falls inside it goes down (punch in and out)
        if (r.region) {
          const A = Math.round(r.region.a * SR), B = Math.round(r.region.b * SR), s0 = Math.max(at, A), e0 = Math.min(at + l.length, B);
          if (e0 <= s0) { k.t.cap.port.onmessage = null; continue; }
          l = l.subarray(s0 - at, e0 - at); rr = rr.subarray(s0 - at, e0 - at); at = s0;
        }
        if (r.overdub) writeMix(k.t, at, l, rr); else write(k.t, at, l, rr);
        k.t.cap.port.onmessage = null;
      }
      renderStrips(); saveAudio();
    }, 120);
  }

  // ---------- the deck's settings (the gear in its title bar) ----------
  function buildSettings() {
    const w = root.closest(".pb__win"), btn = w && w.querySelector("[data-mod-set]");
    const applyLook = () => { if (w) w.classList.toggle("tape-cream", opts.look === "cream"); };
    applyLook();
    if (!btn) return;
    const seg = (k, list) => `<div class="pb__seg" data-o="${k}">${list.map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join("")}</div>`;
    const menu = document.createElement("div");
    menu.className = "pb__set pb__set--mod"; menu.hidden = true;
    menu.innerHTML = `
      <div class="pb__set-row"><span>Look</span>${seg("look", [["dark", "Dark"], ["cream", "Cream"]])}</div>
      <div class="pb__set-row"><span>Tape</span>${seg("tapeType", [["normal", "Normal"], ["chrome", "Chrome"], ["metal", "Metal"]])}</div>
      <div class="pb__set-row"><span>Noise reduction</span>${seg("nr", [["off", "Off"], ["b", "B"], ["c", "C"]])}</div>
      <div class="pb__set-row"><span>Count-in</span>${seg("countBars", [["1", "1 bar"], ["2", "2 bars"]])}</div>
      <div class="pb__set-row"><span>Click level</span><input type="range" min="0" max="100" data-o="clickLevel" aria-label="${NAME} click level"></div>
      <div class="pb__set-row"><span>Pre-roll</span>${seg("preroll", [["0", "Off"], ["1", "1 s"], ["2", "2 s"]])}</div>
      <div class="pb__set-row"><span>Input latency</span>${seg("latency", [["off", "Off"], ["on", "Make up"]])}</div>`;
    w.append(menu);
    const sync2 = () => { menu.querySelectorAll(".pb__seg").forEach((g) => g.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === String(opts[g.dataset.o]))))); menu.querySelector("[data-o=clickLevel]").value = opts.clickLevel; };
    menu.addEventListener("click", (e) => {
      const b = e.target.closest(".pb__seg button"); if (!b) return;
      const k = b.parentElement.dataset.o; opts[k] = k === "countBars" || k === "preroll" ? +b.dataset.v : b.dataset.v;
      sync2(); applyLook(); applyTape(); saveSet();
    });
    menu.querySelector("[data-o=clickLevel]").addEventListener("input", (e) => { opts.clickLevel = +e.target.value; saveSet(); });
    btn.addEventListener("click", () => { menu.hidden = !menu.hidden; btn.setAttribute("aria-pressed", String(!menu.hidden)); if (!menu.hidden) sync2(); });
    document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) { menu.hidden = true; btn.setAttribute("aria-pressed", "false"); } });
  }

  // ---------- click ----------
  function blip(at, accent) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = accent ? 1760 : 1180; o.type = "triangle";
    const lv = Math.max(0.0002, (opts.clickLevel / 100) * (accent ? 0.5 : 0.32));
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(lv, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    o.connect(g).connect(AudioCore.master()); o.start(at); o.stop(at + 0.06);
  }
  const clicked = new Set();
  setInterval(() => {
    if (!clickOn || !(state === "play" || state === "rec")) return;
    const beat = 60 / AudioCore.transport().bpm, now = ctx.currentTime, u = startPos + dir * Math.max(0, now - startT) * rate;
    for (let k = 0; k < 3; k++) {
      const idx = dir > 0 ? Math.ceil(u / beat) + k : Math.floor(u / beat) - k, at = startT + ((idx * beat - startPos) * dir) / rate;
      if (idx < 0 || at > now + 0.15 || at < now - 0.005 || clicked.has(idx)) continue;
      clicked.add(idx); blip(at, ((idx % 4) + 4) % 4 === 0);
    }
  }, 25);

  // ---------- offline mix: bounces and the WAV ----------
  async function renderMix(master) {
    const L = lenS(); if (!L) return null;
    const r = master ? rate : 1, n = Math.ceil(L / r) + Math.round(SR * 0.05), oc = new OfflineAudioContext(2, n, SR), cs = cablesNow();
    const wkOK = oc.audioWorklet ? await compLoad(oc) : false;
    const bus = oc.createGain(); let tail = bus;
    let wo = null, fo = null;
    if (master) {
      const sh = oc.createWaveShaper(), lp = oc.createBiquadFilter(), hp = oc.createBiquadFilter(), g = oc.createGain(), out = oc.createGain();
      sh.curve = driveCurve(tape.drive * TAPE_TYPE[opts.tapeType].k); sh.oversample = "4x"; lp.type = "lowpass"; lp.Q.value = 0.5; lp.frequency.value = tLp.frequency.value; hp.type = "highpass"; hp.frequency.value = 45; g.gain.value = 0.9;
      const pre = oc.createBiquadFilter(), de = oc.createBiquadFilter(), bump = oc.createBiquadFilter();
      pre.type = de.type = "highshelf"; pre.frequency.value = de.frequency.value = 3000; pre.gain.value = 6; de.gain.value = -6;
      bump.type = "peaking"; bump.Q.value = 1.1; bump.gain.value = 2.5; bump.frequency.value = 90 * r;
      const room = oc.createGain(); room.gain.value = 1 / 4;
      bus.connect(pre).connect(room).connect(sh).connect(de).connect(bump).connect(lp).connect(hp).connect(g).connect(out); tail = out;
      const hs = oc.createBufferSource(), hg = oc.createGain(); hs.buffer = nb; hs.loop = true; hg.gain.value = Math.pow(tape.hiss / 100, 2) * 0.05 * NR[opts.nr].hiss; hs.connect(hg).connect(out); hs.start();
      const w = tape.wow / 100;
      wo = oc.createGain(); fo = oc.createGain(); wo.gain.value = r * 0.006 * w; fo.gain.value = r * 0.0025 * w;
      const o1 = oc.createOscillator(), o2 = oc.createOscillator(); o1.frequency.value = 0.55; o2.frequency.value = 7.3; o1.connect(wo); o2.connect(fo); o1.start(); o2.start();
    }
    tail.connect(oc.destination);
    const anySolo = tracks.some((t) => t.set.solo);
    for (const t of tracks) {
      const s = t.set;
      if (!t.len || s.mute || (anySolo && !s.solo) || cs.some(([f]) => f === name(t))) continue;
      const src = oc.createBufferSource(); src.buffer = buf(t, L, false); src.playbackRate.value = r;
      if (wo) { wo.connect(src.playbackRate); fo.connect(src.playbackRate); }
      const sn = stripNodes(oc, wkOK); stripSet(sn, s, false);
      src.connect(sn.hi); sn.pan.connect(bus); src.start(0);
    }
    return oc.startRendering();
  }
  async function bounce() {
    const b = await renderMix(false); if (!b) return;
    pushUndo();
    const used = tracks.filter((t) => t.len && !t.set.mute);
    const t = tracks.find((x) => !x.len && !x.set.arm) || addTrack();
    write(t, 0, b.getChannelData(0).slice(0, lenS()), b.getChannelData(1).slice(0, lenS()));
    used.forEach((u) => { if (u !== t) u.set.mute = true; });
    renderStrips(); applyAll(); saveAudio();
  }
  const wav = (b) => AudioCore.wav([...Array(b.numberOfChannels)].map((_, c) => b.getChannelData(c)), b.sampleRate);
  async function eject() {
    const b = await renderMix(true); if (!b) return;
    const a = document.createElement("a"); a.href = URL.createObjectURL(wav(b)); a.download = `${tapeName.replace(/[^\w\- ]+/g, "").trim() || "tape"}.wav`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- keeping the tape ----------
  const saveSet = () => localStorage.setItem("patchbay-tape-set:" + NAME, JSON.stringify({ tracks: tracks.map((t) => t.set), monitor, sync, overdub, countIn, clickOn, region, opts }));
  const idb = () => new Promise((res, rej) => { const q = indexedDB.open("patchy-tape", 1); q.onupgradeneeded = () => q.result.createObjectStore("t"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  let saveT = 0;
  function saveAudio() {
    saveSet();
    clearTimeout(saveT);
    saveT = setTimeout(async () => {
      try { const db = await idb(), tx = db.transaction("t", "readwrite"); tx.objectStore("t").put(tracks.map((t) => (t.len ? { l: t.l.subarray(0, t.len).slice(), r: t.r.subarray(0, t.len).slice() } : null)), "tracks:" + NAME); } catch {}
    }, 300);
  }
  async function loadAudio() {
    try {
      const db = await idb(), data = await new Promise((res) => { const q = db.transaction("t").objectStore("t").get("tracks:" + NAME); q.onsuccess = () => res(q.result); q.onerror = () => res(null); });
      if (restored) return; // a saved patch already put its own tape in
      if (!Array.isArray(data)) return;
      while (!CASSETTE && tracks.length < data.length) addTrack(false);
      data.slice(0, tracks.length).forEach((d, i) => { if (d && d.l && d.l.length) { const t = tracks[i]; t.l = d.l; t.r = d.r; t.len = d.l.length; t.ver++; } });
      renderStrips(); applyAll();
    } catch {}
  }

  // ---------- deck controls ----------
  const keys = { rec: $("[data-tape-rec]"), play: $("[data-tape-play]"), loop: $("[data-tape-loop]"), rew: $("[data-tape-rew]"), rev: $("[data-tape-rev]"), mon: $("[data-tape-mon]"), sync: $("[data-tape-sync]"), dub: $("[data-tape-dub]"), count: $("[data-tape-count]"), click: $("[data-tape-click]"), in: $("[data-tape-in]"), out: $("[data-tape-out]") };
  $$("[data-tape-knob]").forEach((el) => {
    const k = el.dataset.tapeKnob, outEl = el.querySelector("output");
    const show = (v) => (k === "speed" ? `${v - 50 > 0 ? "+" : ""}${v - 50}%` : `${v}%`);
    const kn = AudioCore.knob(el, (v) => {
      const p = curPos();
      tape[k] = v; outEl.textContent = show(v); applyTape();
      // varispeed while running: the counter carries on from here at the new speed
      if (state === "play" || state === "rec") { startPos = p; startT = ctx.currentTime; srcs.forEach((s) => s.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.08)); }
    });
    tape[k] = kn.get(); outEl.textContent = show(tape[k]);
  });
  keys.rec.addEventListener("click", () => record());
  keys.play.addEventListener("click", () => { AudioCore.wake(); if (state === "rec") return; if (state === "play") stop(); else play(state === "rew" ? curPos() : pos); });
  $("[data-tape-stop]").addEventListener("click", () => stop());
  keys.rew.addEventListener("click", () => { AudioCore.wake(); rewind(); });
  keys.rev.addEventListener("click", () => { if (state === "rec") return; const p = curPos(); dir = -dir; keys.rev.setAttribute("aria-pressed", String(dir < 0)); if (state === "play") play(p); });
  keys.loop.addEventListener("click", () => { loop = !loop; keys.loop.setAttribute("aria-pressed", String(loop)); if (state === "play") play(curPos()); });
  keys.mon.addEventListener("click", () => { AudioCore.wake(); monitor = !monitor; keys.mon.setAttribute("aria-pressed", String(monitor)); applyTape(); applyAll(); saveSet(); });
  keys.sync.addEventListener("click", () => { sync = !sync; keys.sync.setAttribute("aria-pressed", String(sync)); saveSet(); });
  const toggle = (key, get, set) => key.addEventListener("click", () => { set(!get()); key.setAttribute("aria-pressed", String(get())); applyAll(); saveSet(); });
  toggle(keys.dub, () => overdub, (v) => { overdub = v; });
  toggle(keys.count, () => countIn, (v) => { countIn = v; });
  toggle(keys.click, () => clickOn, (v) => { clickOn = v; clicked.clear(); });
  // loop region: In and Out at the counter; double-click either to clear it
  const showRegion = () => { const on = !!(region && region.b > region.a + 0.05); keys.in.setAttribute("aria-pressed", String(on)); keys.out.setAttribute("aria-pressed", String(on)); };
  const setEdge = (k) => {
    const p = curPos(); region = region || { a: 0, b: lenS() / SR || p };
    region[k] = p; if (region.b < region.a) [region.a, region.b] = [region.b, region.a];
    showRegion(); saveSet(); if (state === "play" && loop) play(curPos());
  };
  keys.in.addEventListener("click", () => setEdge("a"));
  keys.out.addEventListener("click", () => setEdge("b"));
  [keys.in, keys.out].forEach((k) => k.addEventListener("dblclick", () => { region = null; showRegion(); saveSet(); }));
  $("[data-tape-eject]").addEventListener("click", () => eject());
  $("[data-tape-undo]").addEventListener("click", () => doUndo());
  if ($("[data-tape-bounce]")) $("[data-tape-bounce]").addEventListener("click", () => bounce());
  function doUndo() {
    if (state === "rec" || !undo.length) return;
    const n0 = tracks.length;
    stop(); restore(undo.pop());
    registerAll(Math.max(0, n0 - tracks.length)); renderStrips(); applyAll(); saveAudio();
  }
  root.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "z" && !e.target.matches("input[type=text], textarea")) { e.preventDefault(); doUndo(); } });
  AudioCore.onTransport((tr) => {
    if (!sync || syncing) return;
    syncing = true;
    if (tr.playing && state === "stop") { if (tracks.some((t) => t.set.arm)) record(); else play(pos); }
    else if (!tr.playing && (state === "play" || state === "rec")) stop();
    syncing = false;
  });

  // ---------- tracks: channel strips ----------
  const stripsEl = $("[data-tape-strips]");
  function addTrack(render = true) {
    const t = makeTrack(); tracks.push(t);
    if (!CASSETTE) AudioCore.register(name(t), { in: t.inNode, out: t.out });
    if (render) applyTrack(t);
    return t;
  }
  function removeTrack(t) {
    const i = tracks.indexOf(t), n0 = tracks.length, map = {};
    pushUndo();
    for (let k = i; k < n0; k++) map[tn(k + 1)] = k === i ? null : tn(k);
    tracks.splice(i, 1); dropTrack(t);
    registerAll(1);
    document.dispatchEvent(new CustomEvent("pb-rename", { detail: map }));
    renderStrips(); applyAll(); saveAudio();
  }
  const knobHTML = (k, label, v, def, nm) => `<label class="rv__knob pb__knob mt__knob" data-mt-knob="${k}" data-ac-knob><input class="wind__input" type="range" min="0" max="100" value="${v}" data-default="${def}" aria-label="${nm} ${label}"><svg viewBox="0 0 48 48" aria-hidden="true"><path class="pb__track" d="M 9.86 38.14 A 20 20 0 1 1 38.14 38.14"/><path class="pb__arc" d="" data-ac-arc/><circle class="rv__rim" cx="24" cy="24" r="15"/><line class="rv__ptr" x1="24" y1="11" x2="24" y2="19" data-ac-pointer/></svg><span class="rv__lbl">${label}</span></label>`;
  function renderStrips() {
    if (!stripsEl) return;
    stripsEl.innerHTML = tracks.map((t, i) => {
      const s = t.set, nm = tn(i + 1);
      return `<div class="mt__strip" data-mt="${i}" style="--tc: ${TRACK_COLORS[i % 4]}">
        <div class="mt__top"><button class="pb__jack pb__jack--in pb__jack--audio" type="button" data-pb-in="${nm}" aria-label="${nm} input" title="Audio in"></button><span class="mt__num${t.len ? " has" : ""}">${i + 1}</span><button class="pb__jack pb__jack--out pb__jack--audio" type="button" data-pb-out="${nm}" aria-label="${nm} output" title="Audio out"></button></div>
        ${CASSETTE ? "" : `<button class="mt__in${s.src ? " is-own" : ""}" type="button" data-mt-in aria-label="${nm} input: ${srcLabel(s.src)}" title="Input: ${srcLabel(s.src)}">${s.src ? srcLabel(s.src) : "In"}</button>`}
        <button class="mt__arm" type="button" data-mt-arm aria-pressed="${s.arm}" aria-label="Arm ${nm}"></button>
        ${knobHTML("hi", "Hi", s.hi, 50, nm)}${knobHTML("lo", "Lo", s.lo, 50, nm)}${knobHTML("comp", "Comp", s.comp, 0, nm)}${knobHTML("pan", "Pan", s.pan, 50, nm)}${knobHTML("send", "Send", s.send || 0, 0, nm)}
        <div class="mt__fader"><div class="mt__slot" data-mt-fader tabindex="0" role="slider" aria-label="${nm} level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.vol}"><i class="mt__cap"></i></div><canvas class="mt__meter" data-mt-meter></canvas></div>
        <div class="mt__ms"><button class="mt__btn" type="button" data-mt-mute aria-pressed="${s.mute}" aria-label="Mute ${nm}">M</button><button class="mt__btn" type="button" data-mt-solo aria-pressed="${s.solo}" aria-label="Solo ${nm}">S</button></div>
        <button class="mt__x" type="button" data-mt-x aria-label="${t.len ? "Clear" : "Remove"} ${nm}">\u00d7</button>
      </div>`;
    }).join("") + `<button class="mt__add" type="button" data-tape-add aria-label="Add a track">+</button>`;
    $("[data-tape-add]").addEventListener("click", () => { addTrack(); renderStrips(); saveSet(); });
    $$("[data-mt]").forEach((el) => {
      const t = tracks[+el.dataset.mt], s = t.set;
      el.querySelectorAll("[data-mt-knob]").forEach((kn) => AudioCore.knob(kn, (v) => { s[kn.dataset.mtKnob] = v; applyTrack(t); saveSet(); }));
      const tog = (sel, k, after) => { const b = el.querySelector(sel); b.addEventListener("click", () => { s[k] = !s[k]; b.setAttribute("aria-pressed", String(s[k])); if (after) after(); applyAll(); saveSet(); }); };
      tog("[data-mt-arm]", "arm"); tog("[data-mt-mute]", "mute"); tog("[data-mt-solo]", "solo");
      const inBtn = el.querySelector("[data-mt-in]"); if (inBtn) inBtn.addEventListener("click", () => (inPop.hidden || inFor !== t ? openInPop(t, inBtn) : ((inPop.hidden = true), (inFor = null))));
      el.querySelector("[data-mt-x]").addEventListener("click", () => {
        if (state === "rec") return;
        if (t.len) { pushUndo(); t.l = t.r = null; t.len = 0; t.ver++; if (state !== "stop") stop(); renderStrips(); saveAudio(); }
        else if (tracks.length > 1) removeTrack(t);
      });
      // fader: drag the cap, wheel, arrow keys; double-click goes back to unity
      const slot = el.querySelector("[data-mt-fader]"), cap = slot.firstElementChild;
      const setV = (v) => { s.vol = Math.round(Math.max(0, Math.min(100, v))); cap.style.bottom = `calc(${s.vol}% - ${s.vol / 100} * 0.9rem)`; slot.setAttribute("aria-valuenow", s.vol); applyTrack(t); };
      setV(s.vol);
      let drag = null;
      slot.addEventListener("pointerdown", (e) => { e.preventDefault(); slot.setPointerCapture(e.pointerId); const r = slot.getBoundingClientRect(); drag = { y: e.clientY, v: e.target === cap ? s.vol : ((r.bottom - e.clientY) / r.height) * 100, h: r.height }; setV(drag.v); });
      slot.addEventListener("pointermove", (e) => { if (drag) setV(drag.v + ((drag.y - e.clientY) / drag.h) * 100); });
      ["pointerup", "pointercancel"].forEach((ev) => slot.addEventListener(ev, () => { if (drag) saveSet(); drag = null; }));
      slot.addEventListener("dblclick", () => { setV(75); saveSet(); });
      slot.addEventListener("ac-set", (e) => { setV(e.detail * 100); saveSet(); }); // from a MIDI controller
      slot.addEventListener("wheel", (e) => { e.preventDefault(); setV(s.vol - Math.sign(e.deltaY) * 3); saveSet(); }, { passive: false });
      slot.addEventListener("keydown", (e) => { const d = { ArrowUp: 2, ArrowDown: -2 }[e.key]; if (d) { e.preventDefault(); setV(s.vol + d); saveSet(); } });
    });
    stripsEl.classList.toggle("is-many", tracks.length > 8);
    root.style.setProperty("--tracks", String(Math.min(8, tracks.length)));
    document.dispatchEvent(new Event("pb-redraw"));
  }
  if (stripsEl) stripsEl.addEventListener("scroll", () => document.dispatchEvent(new Event("pb-redraw")), { passive: true });
  // ---------- the deck: cassette, counter, REC lamp, VU ----------
  const deck = $("[data-tape-deck]"), dg = deck.getContext("2d"), td = new Float32Array(1024), tdS = new Float32Array(512);
  let labelBox = null, mapBox = null;
  const inLabel = (e) => { if (!labelBox) return false; const r = deck.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, [lx, ly, lw, lh] = labelBox; return x >= lx && x <= lx + lw && y >= ly && y <= ly + lh; };
  deck.addEventListener("click", (e) => {
    if (mapBox && state !== "rec") {
      const r = deck.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, [mx, my, mw, mh, span] = mapBox;
      if (x >= mx - 4 && x <= mx + mw + 4 && y >= my - 6 && y <= my + mh + 6) {
        const p = Math.max(0, Math.min(lenS() / SR, ((x - mx) / mw) * span));
        if (state === "play") play(p); else { if (state === "rew") { stopSources(); setState("stop"); } pos = p; }
        return;
      }
    }
    if (!inLabel(e)) return;
    const n = (prompt("Name this tape", tapeName) || "").trim().slice(0, 28);
    if (n) { tapeName = n; localStorage.setItem("patchbay-tape-name:" + NAME, n); }
  });
  deck.addEventListener("pointermove", (e) => { deck.style.cursor = inLabel(e) ? "text" : ""; });
  const fmtT = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${String(m).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`; };
  const peakOf = (a, arr) => { a.getFloatTimeDomainData(arr); let p = 0; for (const x of arr) p = Math.max(p, Math.abs(x)); return p; };
  const level = (pk) => Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 24) / 27));
  // a stereo LED column pair: green, then yellow, red at the top for clipping
  function ledMeter(c, lv) {
    const [W, H] = AudioCore.fit(c), segs = 16, pad = 2, gap = 2, cw = (W - pad * 2 - gap) / 2, sh = (H - pad * 2) / segs, g = c.getContext("2d");
    g.clearRect(0, 0, W, H);
    for (let ch = 0; ch < 2; ch++) for (let k = 0; k < segs; k++) {
      const on = (k + 1) / segs <= lv[ch] + 0.001, col = k >= segs - 2 ? "255,59,47" : k >= segs - 5 ? "255,206,56" : "52,208,88";
      g.fillStyle = on ? `rgb(${col})` : `rgba(${col},0.13)`;
      g.fillRect(pad + ch * (cw + gap), H - pad - (k + 1) * sh + 1, cw, sh - 2);
    }
  }
  let spin = 0, vu = 0, lastT = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    const p = curPos(), Ls = lenS() / SR;
    if (state === "play" && !loop && (dir > 0 ? p >= Ls : p <= 0)) { stopSources(); pos = dir > 0 ? Ls : 0; setState("stop"); syncTransport(false); }
    if (state === "rec" && dir < 0 && p <= 0) stopRec();
    if (state === "rew" && p <= 0) { stopSources(); pos = 0; setState("stop"); }
    if (!root.isConnected || !deck.clientWidth || AudioCore.idle(root)) return;
    if (AudioCore.resting(root, state === "stop" && vu < 0.002 && tracks.every((t) => !t.mv || (t.mv[0] < 0.002 && t.mv[1] < 0.002)) && !tracks.some((t) => t.set.arm))) return;
    drawDeck(dt, now, p, Ls);
    // strip meters: the input on armed tracks, what the fader passes on the rest
    $$("[data-mt-meter]").forEach((c, i) => {
      const t = tracks[i]; if (!t) return;
      t.mv = t.mv || [0, 0];
      for (let ch = 0; ch < 2; ch++) { const lv = level(Math.max(peakOf(t.ana[ch], tdS), t.set.arm ? peakOf(t.inAna[ch], tdS) : 0)); t.mv[ch] = Math.max(lv, t.mv[ch] * 0.9); }
      ledMeter(c, t.mv);
    });
  }

  function drawDeck(dt, now, p, Ls) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = deck.clientWidth, H = deck.clientHeight;
    if (W < 200 || H < 80) return;
    if (deck.width !== Math.round(W * dpr) || deck.height !== Math.round(H * dpr)) { deck.width = Math.round(W * dpr); deck.height = Math.round(H * dpr); }
    dg.setTransform(dpr, 0, 0, dpr, 0, 0); dg.clearRect(0, 0, W, H);
    const P = pal();
    const cw = Math.min(W - 16, 230), ch = Math.min(H - 30, cw * 0.58), cx = 8, cy = 8;
    dg.fillStyle = P.shell; dg.beginPath(); dg.roundRect(cx, cy, cw, ch, 6); dg.fill();
    dg.strokeStyle = P.edge; dg.lineWidth = 1.5; dg.stroke();
    dg.fillStyle = P.label; dg.beginPath(); dg.roundRect(cx + 8, cy + 6, cw - 16, ch * 0.24, 3); dg.fill();
    if (P.stripes) TRACK_COLORS.forEach((col, i) => { dg.fillStyle = col; dg.fillRect(cx + 8, cy + 6 + ch * 0.24 - 9 + i * 2, cw - 16, 2); });
    else { dg.fillStyle = "#c8102e"; dg.fillRect(cx + 8, cy + 6 + ch * 0.24 - 4, cw - 16, 3); }
    labelBox = [cx + 8, cy + 6, cw - 16, ch * 0.24];
    dg.fillStyle = "#2b2219"; dg.font = "italic 600 11px Georgia, 'Times New Roman', serif"; dg.textAlign = "left";
    dg.fillText(tapeName, cx + 14, cy + 6 + ch * 0.16);
    dg.font = "bold 8px ui-monospace, monospace"; dg.textAlign = "right"; dg.fillStyle = "#6b5236";
    dg.fillText(Ls ? fmtT(Ls) : "C-60", cx + cw - 14, cy + 6 + ch * 0.16);
    // window with reels; tape moves from the left reel to the right one
    const wy = cy + ch * 0.38, wh = ch * 0.44, wx = cx + cw * 0.14, ww = cw * 0.72;
    dg.fillStyle = P.win; dg.beginPath(); dg.roundRect(wx, wy, ww, wh, wh / 2); dg.fill();
    const span = Math.max(Ls, 60), frac = Math.min(1, p / span);
    {
      const my = cy + ch * 0.885, mh = 4, tspan = Math.max(Ls, 1);
      mapBox = [wx, my, ww, mh, tspan];
      dg.fillStyle = P.box; dg.beginPath(); dg.roundRect(wx, my, ww, mh, 2); dg.fill();
      if (Ls) { dg.fillStyle = P.bar; dg.fillRect(wx, my, ww * Math.min(1, Ls / tspan), mh); }
      if (region && region.b > region.a + 0.05) { dg.fillStyle = "rgba(255,179,71,0.75)"; dg.fillRect(wx + (region.a / tspan) * ww, my - 1, ((Math.min(region.b, tspan) - region.a) / tspan) * ww, mh + 2); }
      dg.fillStyle = state === "rec" ? "#ff6a4d" : "#ffd27a"; dg.fillRect(wx + Math.min(1, p / tspan) * ww - 1, my - 3, 2, mh + 6);
    }
    const rMax = wh * 0.46, rMin = wh * 0.2, rl = rMin + (rMax - rMin) * Math.sqrt(1 - frac), rr = rMin + (rMax - rMin) * Math.sqrt(frac);
    if (state === "play" || state === "rec") spin += dt * rate * dir * 4;
    else if (state === "rew") spin -= dt * Math.min(REW, 1.5 + (ctx.currentTime - startT) * 15) * 4;
    [[wx + wh / 2, rl, 1], [wx + ww - wh / 2, rr, 1.3]].forEach(([x, r, f]) => {
      const y = wy + wh / 2;
      dg.fillStyle = P.reel; dg.beginPath(); dg.arc(x, y, r, 0, Math.PI * 2); dg.fill();
      dg.fillStyle = P.hub; dg.beginPath(); dg.arc(x, y, rMin * 0.8, 0, Math.PI * 2); dg.fill();
      dg.strokeStyle = "#3b2f22"; dg.lineWidth = 2;
      for (let k = 0; k < 6; k++) { const a = spin * f * (rMin / Math.max(r, 1)) * 3 + (k * Math.PI) / 3; dg.beginPath(); dg.moveTo(x + Math.cos(a) * rMin * 0.25, y + Math.sin(a) * rMin * 0.25); dg.lineTo(x + Math.cos(a) * rMin * 0.7, y + Math.sin(a) * rMin * 0.7); dg.stroke(); }
    });
    // counter and the square REC lamp
    const lcdX = cx + cw + 10, lcdW0 = W - lcdX - 8, lcdW = lcdW0 - 30;
    dg.fillStyle = P.box; dg.beginPath(); dg.roundRect(lcdX, cy, lcdW, 26, 3); dg.fill();
    dg.save(); dg.shadowColor = state === "rec" ? "rgba(255,90,60,0.8)" : "rgba(255,170,60,0.8)"; dg.shadowBlur = 8;
    dg.fillStyle = state === "rec" ? "#ff6a4d" : "#ffb347"; dg.font = "bold 14px ui-monospace, monospace"; dg.textAlign = "center";
    dg.fillText(fmtT(p), lcdX + lcdW / 2, cy + 18); dg.restore();
    const lx = lcdX + lcdW + 8, ly = cy + 3, ls = 20;
    dg.fillStyle = P.box; dg.fillRect(lx - 2, ly - 2, ls + 4, ls + 4);
    dg.save(); if (state === "rec") { dg.shadowColor = "rgba(255,60,30,0.9)"; dg.shadowBlur = 12; }
    const lgr = dg.createLinearGradient(0, ly, 0, ly + ls);
    if (state === "rec") { lgr.addColorStop(0, "#ff8a6a"); lgr.addColorStop(1, "#d6230f"); } else { lgr.addColorStop(0, "#6e2a1c"); lgr.addColorStop(1, "#4a1a10"); }
    dg.fillStyle = lgr; dg.fillRect(lx, ly, ls, ls); dg.restore();
    dg.fillStyle = "rgba(255,255,255,0.25)"; dg.fillRect(lx + 2, ly + 2, ls - 4, 4);
    // VU: the deck's output (playback and monitoring), or the armed inputs, whichever is louder
    let pk = peakOf(outA, td);
    for (const t of tracks) if (t.set.arm) pk = Math.max(pk, peakOf(t.inAna[0], tdS), peakOf(t.inAna[1], tdS));
    const lv = level(pk);
    vu += (lv - vu) * (lv > vu ? 0.35 : 0.12);
    const bx = lcdX, by = cy + 34, bw = lcdW0, bh = cy + ch - by;
    dg.fillStyle = P.box; dg.beginPath(); dg.roundRect(bx, by, bw, bh, 4); dg.fill();
    const glow = dg.createRadialGradient(bx + bw / 2, by + bh * 0.95, 4, bx + bw / 2, by + bh * 0.7, Math.max(5, bw * 0.75));
    glow.addColorStop(0, "#ffd27a"); glow.addColorStop(0.55, "#f2a03c"); glow.addColorStop(1, "#b9661c");
    dg.fillStyle = glow; dg.beginPath(); dg.roundRect(bx + 3, by + 3, bw - 6, bh - 6, 3); dg.fill();
    const vx = bx + bw / 2, vy = by + bh - 6, vr = Math.max(8, Math.min(bw / 2 - 10, bh - 14)), ang = (t) => Math.PI + 0.35 + t * (Math.PI - 0.7);
    dg.lineWidth = 1.2; dg.font = "6px ui-monospace, monospace"; dg.textAlign = "center";
    [[-20, 0], [-10, 0.3], [-7, 0.42], [-5, 0.52], [-3, 0.63], [0, 0.8], [3, 1]].forEach(([d, t]) => {
      const a = ang(t), r0 = vr - 6, r1 = vr;
      dg.strokeStyle = dg.fillStyle = d > 0 ? "#b01e10" : "#3b2414";
      dg.beginPath(); dg.moveTo(vx + Math.cos(a) * r0, vy + Math.sin(a) * r0); dg.lineTo(vx + Math.cos(a) * r1, vy + Math.sin(a) * r1); dg.stroke();
      dg.fillText(String(d), vx + Math.cos(a) * (r0 - 6), vy + Math.sin(a) * (r0 - 6) + 2);
    });
    dg.strokeStyle = "#b01e10"; dg.lineWidth = 3; dg.beginPath(); dg.arc(vx, vy, vr - 2, ang(0.8), ang(1)); dg.stroke();
    dg.fillStyle = "#3b2414"; dg.font = "bold 8px ui-monospace, monospace"; dg.fillText("VU", vx, vy - vr * 0.38);
    const na = ang(vu);
    dg.save(); dg.shadowColor = "rgba(40,20,5,0.5)"; dg.shadowBlur = 3; dg.shadowOffsetY = 1;
    dg.strokeStyle = "#1a0f08"; dg.lineWidth = 1.6; dg.beginPath(); dg.moveTo(vx, vy); dg.lineTo(vx + Math.cos(na) * (vr - 2), vy + Math.sin(na) * (vr - 2)); dg.stroke(); dg.restore();
    dg.fillStyle = P.box; dg.beginPath(); dg.arc(vx, vy, 4, Math.PI, 2 * Math.PI); dg.fill();
    const gl = dg.createLinearGradient(0, by, 0, by + bh); gl.addColorStop(0, "rgba(255,255,255,0.22)"); gl.addColorStop(0.4, "rgba(255,255,255,0)");
    dg.fillStyle = gl; dg.beginPath(); dg.roundRect(bx + 3, by + 3, bw - 6, bh - 6, 3); dg.fill();
  }

  // ---------- start ----------
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("patchbay-tape-set:" + NAME) || "null"); } catch {}
  // a Cassette is one track, always armed, heard through the tape (an insert) unless MON is turned off
  const sets = CASSETTE ? [{ ...((saved && saved.tracks && saved.tracks[0]) || {}), arm: true }] : saved && Array.isArray(saved.tracks) && saved.tracks.length ? saved.tracks : [{}, {}, {}, {}];
  sets.forEach((s) => { const t = makeTrack(s); tracks.push(t); });
  // tracks that had their own input get it back, if the page may already use the microphone (no prompt on load)
  if (tracks.some((t) => t.set.src)) {
    const back = () => tracks.forEach((t) => { if (t.set.src) setSource(t, t.set.src).then(() => renderStrips()); });
    if (navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: "microphone" }).then((q) => { if (q.state === "granted") listDevices().then(back); else tracks.forEach((t) => { t.set.src = ""; }); }).catch(() => {});
  }
  registerAll();
  monitor = saved ? !!saved.monitor : CASSETTE; sync = !!(saved && saved.sync);
  if (saved) { overdub = !!saved.overdub; countIn = !!saved.countIn; clickOn = !!saved.clickOn; region = saved.region || null; Object.assign(opts, saved.opts || {}); }
  buildSettings();
  keys.dub.setAttribute("aria-pressed", String(overdub)); keys.count.setAttribute("aria-pressed", String(countIn)); keys.click.setAttribute("aria-pressed", String(clickOn)); showRegion();
  keys.mon.setAttribute("aria-pressed", String(monitor)); keys.sync.setAttribute("aria-pressed", String(sync));
  applyTape(); renderStrips(); applyAll(); loadAudio();
  // saved patches take the whole tape with them: tracks, their settings and the audio
  AudioCore.tapes = AudioCore.tapes || {};
  AudioCore.tapes[NAME] = {
    get: () => ({ opts: { ...opts }, tapeName, monitor, sets: tracks.map((t) => ({ ...t.set })), data: tracks.map((t) => (t.len ? { l: t.l.slice(0, t.len), r: t.r.slice(0, t.len) } : null)) }),
    set(v) {
      if (!v || !Array.isArray(v.sets) || state === "rec") return;
      restored = true; stop();
      const n0 = tracks.length;
      if (!CASSETTE) { while (tracks.length < v.sets.length) addTrack(false); while (tracks.length > Math.max(1, v.sets.length)) dropTrack(tracks.pop()); }
      tracks.forEach((t, i) => {
        const d = v.data && v.data[i];
        t.set = { ...t.set, ...(v.sets[i] || {}) }; if (CASSETTE) t.set.arm = true;
        t.l = d ? d.l : null; t.r = d ? d.r : null; t.len = d ? d.l.length : 0; t.ver++;
      });
      registerAll(Math.max(0, n0 - tracks.length));
      if (v.tapeName) { tapeName = v.tapeName; localStorage.setItem("patchbay-tape-name:" + NAME, tapeName); }
      monitor = !!v.monitor; keys.mon.setAttribute("aria-pressed", String(monitor));
      if (v.opts) { Object.assign(opts, v.opts); const w = root.closest(".pb__win"); if (w) w.classList.toggle("tape-cream", opts.look === "cream"); }
      renderStrips(); applyTape(); applyAll(); saveAudio();
    },
  };
  requestAnimationFrame(function loop(now) { requestAnimationFrame(loop); try { frame(now); } catch {} });
}
AudioCore.defineType("Multitrack", initTape);
AudioCore.defineType("Cassette", initTape);
document.querySelectorAll("[data-tape]").forEach((r) => initTape(r));
