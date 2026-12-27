// Patchy Lab on /lab/patch-bay/: every module is a window in a workspace with its jacks in its title bar
// (a Multitrack has a pair on each track). Audio cables run between audio jacks and MIDI cables between
// MIDI jacks; AudioCore does the routing. Click a jack for a list of everything it can connect to, or drag
// from it. Cables are ropes: a chain of points with a little slack and stiffness that windows push aside,
// so they drape around the modules and move live when a window is dragged. A path search on a grid
// picks which way round the windows a new cable starts and how long each cable should be (or, in the
// Grid setting, is drawn as it is). Settings (the gear) are kept for the whole patcher; Learn maps any
// knob, fader, button or menu to a MIDI controller; a map of the workspace shows when it is too tall to
// see at once; saved patches keep everything, the tape included. Undo steps back through cable, window
// and patch changes (Cmd/Ctrl+Z when the patcher was clicked last; inside a module its own undo). Windows move, fold and close; + Module adds another of most modules (each module type has an
// init(root, name) and a template on the page). Layout, instances and the current patch stay in this browser.
document.querySelectorAll("[data-patchbay]").forEach((bar) => {
  const space = document.querySelector("[data-pb-space]"), under = space.querySelector("[data-pb-cables]"), over = space.querySelector("[data-pb-cables-top]");
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const ctx = AudioCore.ctx();
  const lerpExp = (a, b, x) => a * Math.pow(b / a, x);
  // an embedded patcher (a module's own page) keeps its own layout and patch; settings are shared
  // solo: a module on its own page (Multitrack, Tape Loop, Bounce): no toolbar, no cables, no moving windows;
  // the routing (input, module, output) still runs underneath
  const SOLO = "pbSolo" in bar.dataset;
  const KP = bar.dataset.pbKey ? `pb-${bar.dataset.pbKey}:` : "";
  const LKEY = KP + "patchbay-layout-3", CKEY = KP + "patchbay-current", SKEY = "patchbay-settings";
  const prefs = { sampleRate: 0, exportBits: 24, cables: "rope", slack: 40, show: "always", map: "auto", spacing: "roomy", snap: true, midiIn: "", visuals: "full", quality: "high", flow: "off", clips: "on" };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(SKEY) || "{}")); } catch {}
  const savePrefs = () => localStorage.setItem(SKEY, JSON.stringify(prefs));
  // clip finder state: the peak held on each audio source (see the clip finder further down)
  const clipSt = {};
  const clipState = (n) => { const s = clipSt[n]; return !s || prefs.clips === "off" ? "" : s.hold >= 4 ? "hard" : s.hold >= 1 ? "soft" : ""; };
  const dbfs = (v) => { if (v < 1e-5) return "silent"; const d = 20 * Math.log10(v); return `${d >= 0 ? "+" : ""}${d.toFixed(1)} dBFS`; };
  // cable flow state (drawn by draw(), moved by the flow clock further down)
  const flowOff = {}, flowLvl = {}, flowMidi = {}, flowTaps = new Map();
  const flowOp = (kind, from) => (kind === "midi" ? Math.max(0.06, Math.min(1, flowMidi[from] || 0)) : 0.08 + 0.92 * (flowLvl[from] || 0));
  let GAP = prefs.spacing === "compact" ? 14 : 22;
  // the order windows are packed in, roughly the way signal flows
  const ORDER = ["Sequencer", "AV Color", "Master", "Audio In", "LFO", "Envelope", "MIDI In", "MIDI Out", "Resynth", "Wind Generator", "Delay", "Tape Loop", "Bounce", "Filter", "Scope", "Multitrack", "Cassette", "Output", "Roomverb"];
  const WIDTH = { Master: 340, LFO: 290, Envelope: 330, Scope: 300, Delay: 270, "Tape Loop": 330, Bounce: 330, Filter: 300, "MIDI In": 250, "MIDI Out": 250, "Audio In": 290, Output: 200, Sequencer: 500, "AV Color": 430, Resynth: "full", "Wind Generator": 600, Roomverb: "full", Multitrack: "auto", Cassette: "auto" };
  const MULTI = new Set(["Master", "LFO", "Envelope", "Scope", "Audio In", "Sequencer", "Resynth", "Wind Generator", "Roomverb", "Delay", "Tape Loop", "Bounce", "Filter", "Multitrack", "Cassette"]);
  const WINDOW_INIT = new Set(["Master", "Delay", "Tape Loop", "Bounce", "Filter", "Audio In", "LFO", "Envelope", "Scope"]);
  const ROOT_SEL = "[data-synth], [data-wind], [data-roomverb], [data-seq], [data-tape]";
  const jackName = (j) => j.dataset.pbOut || j.dataset.pbIn || j.dataset.pbMout || j.dataset.pbMin || j.dataset.pbModout;
  const isModJack = (j) => "pbModout" in j.dataset;
  const isOutJack = (j) => "pbOut" in j.dataset || "pbMout" in j.dataset;
  const kindOf = (j) => ("pbOut" in j.dataset || "pbIn" in j.dataset ? "audio" : "midi");

  // ---------- Delay, Filter, Output ----------
  const knobs = {}, val = {}, filters = {};
  function bindKnobs(w, name, set) {
    knobs[name] = knobs[name] || {}; val[name] = val[name] || {};
    w.querySelectorAll("[data-pb-knob]").forEach((el) => {
      const k = el.dataset.pbKnob, out = el.querySelector("output");
      knobs[name][k] = AudioCore.knob(el, (v) => { val[name][k] = v; out.textContent = set[k](v); });
      val[name][k] = knobs[name][k].get(); out.textContent = set[k](val[name][k]);
    });
  }
  function initDelay(w, name) {
    const dIn = ctx.createGain(), dOut = ctx.createGain(), dDry = ctx.createGain(), dWet = ctx.createGain();
    const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = "explicit";
    const dl = ctx.createDelay(2), dr = ctx.createDelay(2), fbL = ctx.createGain(), fbR = ctx.createGain(), merge = ctx.createChannelMerger(2);
    // like the classic echoes: each repeat goes through a tone filter, a low cut and a little saturation,
    // so it darkens and warms instead of piling up harsh copies; the time wanders very slightly, like tape
    const loop = () => {
      const lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter(), sat = ctx.createWaveShaper(), n = 1024, c = new Float32Array(n);
      lp.type = "lowpass"; lp.Q.value = 0.4; hp.type = "highpass"; hp.frequency.value = 120; hp.Q.value = 0.5;
      const room = ctx.createGain(); room.gain.value = 1 / 4;
      for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 4; c[i] = Math.tanh(x * 1.4) / Math.tanh(1.4); }
      sat.curve = c; sat.oversample = "2x";
      lp.connect(hp).connect(room).connect(sat);
      return { lp, hp, sat };
    };
    const A = loop(), B = loop();
    dIn.connect(dDry).connect(dOut); dIn.connect(mono).connect(dl);
    dl.connect(A.lp); A.sat.connect(fbL).connect(dr); dr.connect(B.lp); B.sat.connect(fbR).connect(dl);
    dl.connect(merge, 0, 0); dr.connect(merge, 0, 1); merge.connect(dWet).connect(dOut);
    const wob = ctx.createOscillator(), wobG = ctx.createGain(); wob.frequency.value = 0.35; wobG.gain.value = 0.0012; wob.connect(wobG); wobG.connect(dl.delayTime); wobG.connect(dr.delayTime); wob.start();
    AudioCore.register(name, { in: dIn, out: dOut });
    const ease = (prm, v, tau = 0.03) => prm.setTargetAtTime(v, ctx.currentTime, tau);
    bindKnobs(w, name, {
      "delay-time": (v) => { const t = lerpExp(0.03, 1.2, v / 100); ease(dl.delayTime, t, 0.08); ease(dr.delayTime, t, 0.08); return `${Math.round(t * 1000)} ms`; },
      "delay-fb": (v) => { const g = (v / 100) * 0.92; ease(fbL.gain, g); ease(fbR.gain, g); return `${v}%`; },
      "delay-tone": (v) => { const f = lerpExp(900, 16000, v / 100); ease(A.lp.frequency, f); ease(B.lp.frequency, f); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} k`; },
      "delay-mix": (v) => { const m = v / 100; ease(dDry.gain, Math.cos((m * Math.PI) / 2)); ease(dWet.gain, Math.sin((m * Math.PI) / 2)); return `${v}%`; },
    });
  }
  // two echoes with a world to them: a loop of tape (public/dsp/tapeloop.js) and a bouncing ball (public/dsp/bounce.js).
  // Both pass the dry sound straight through until their worklet has loaded.
  const dspLoads = {};
  const dspLoad = (file) => dspLoads[file] || (dspLoads[file] = ctx.audioWorklet.addModule((space.dataset.dsp || "/dsp/") + file));
  // tempo sync: the knob steps through note lengths that fit its range at the current tempo
  const NOTE_DIVS = [["1/32", 0.125], ["1/16", 0.25], ["1/8T", 1 / 3], ["1/8", 0.5], ["1/4T", 2 / 3], ["1/8.", 0.75], ["1/4", 1], ["1/2T", 4 / 3], ["1/4.", 1.5], ["1/2", 2], ["1/2.", 3], ["1 bar", 4], ["2 bars", 8]];
  const synced = (v, lo, hi) => {
    const beat = 60 / AudioCore.transport().bpm, fit = NOTE_DIVS.filter(([, b]) => b * beat >= lo && b * beat <= hi), list = fit.length ? fit : [NOTE_DIVS[6]];
    const [lab, b] = list[Math.round((v / 100) * (list.length - 1))];
    return [lab, b * beat];
  };
  function syncSwitch(w, sel, btn, resync) {
    const light = () => btn.setAttribute("aria-pressed", String(sel.value === "on"));
    btn.addEventListener("click", () => { sel.value = sel.value === "on" ? "off" : "on"; sel.dispatchEvent(new Event("change", { bubbles: true })); });
    sel.addEventListener("change", () => { light(); resync(); });
    AudioCore.onTransport(() => { if (sel.value === "on") resync(); });
    light();
  }
  const fmtT = (t) => (t < 1 ? `${Math.round(t * 1000)} ms` : `${t.toFixed(2)} s`);
  function dryWet(w, name, file, proc) {
    const input = ctx.createGain(), out = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
    input.connect(dry).connect(out); wet.connect(out);
    AudioCore.register(name, { in: input, out });
    const box = { node: null, queue: {}, onmsg: null, send(m) { if (this.node) this.node.port.postMessage(m); else Object.assign(this.queue, m); } };
    dspLoad(file).then(() => {
      box.node = new AudioWorkletNode(ctx, proc, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      box.node.port.onmessage = (e) => box.onmsg && box.onmsg(e.data);
      input.connect(box.node).connect(wet);
      box.node.port.postMessage(box.queue);
    }).catch(() => {});
    box.mix = (v) => { const m = v / 100; dry.gain.setTargetAtTime(Math.cos((m * Math.PI) / 2), ctx.currentTime, 0.03); wet.gain.setTargetAtTime(Math.sin((m * Math.PI) / 2), ctx.currentTime, 0.03); return `${v}%`; };
    return box;
  }
  // Tape Loop: drag the playback heads round the loop; 1-4 switch them on and off; the scissors splice in fresh tape
  function initTapeLoop(w, name) {
    const box = dryWet(w, name, "tapeloop.js", "pb-tapeloop"), st = { len: 0.53 }, syncSel = w.querySelector("select[data-tl-sync]");
    let view = { bins: null, bi: 0, len: 0.53, wear: 0.3, hl: [0, 0, 0, 0] }, splicedAt = -9;
    box.onmsg = (d) => { view = d; };
    bindKnobs(w, name, {
      "tl-len": (v) => { let lab; if (syncSel.value === "on") [lab, st.len] = synced(v, 0.08, 2.5); else st.len = lerpExp(0.08, 2.5, v / 100); box.send({ len: st.len }); return lab || fmtT(st.len); },
      "tl-fb": (v) => { box.send({ fb: v / 100 }); return `${v}%`; },
      "tl-age": (v) => { box.send({ age: v / 100 }); return `${v}%`; },
      "tl-mix": box.mix,
    });
    const posEls = [...w.querySelectorAll("[data-tl-pos]")], onEls = [...w.querySelectorAll("[data-tl-on]")], btns = [...w.querySelectorAll("[data-tl-heads] button")];
    let heads = [];
    const readHeads = () => {
      heads = posEls.map((p, i) => ({ pos: +p.value / 100, on: onEls[i].value === "on" }));
      btns.forEach((b, i) => b.setAttribute("aria-pressed", String(heads[i].on)));
      box.send({ heads });
    };
    posEls.forEach((el) => el.addEventListener("input", readHeads));
    onEls.forEach((el) => el.addEventListener("change", readHeads));
    btns.forEach((b, i) => b.addEventListener("click", () => { onEls[i].value = heads[i].on ? "off" : "on"; onEls[i].dispatchEvent(new Event("change", { bubbles: true })); }));
    readHeads();
    syncSwitch(w, syncSel, w.querySelector("[data-tl-syncb]"), () => knobs[name]["tl-len"].set(val[name]["tl-len"]));
    w.querySelector("[data-tl-splice]").addEventListener("click", () => { box.send({ splice: true }); if (view.bins) view.bins.fill(0); splicedAt = performance.now(); });
    // the loop: round two reels, the record head at the bottom left, the tape running right along the bottom
    const cv = w.querySelector("[data-tl-view]"), g2 = cv.getContext("2d");
    let geo = null;
    const shape = (W, H) => {
      const r = H * 0.27, rt = r + H * 0.06, cy = H * 0.5, cx1 = W * 0.2 + r * 0.2, cx2 = W * 0.8 - r * 0.2, Lb = cx2 - cx1, Ls = Math.PI * rt;
      return { W, H, r, rt, cy, cx1, cx2, Lb, Ls, P: 2 * Lb + 2 * Ls };
    };
    const at = (s) => {
      const { rt, cy, cx1, cx2, Lb, Ls, P } = geo;
      let d = (((s % 1) + 1) % 1) * P;
      if (d < Lb) return [cx1 + d, cy + rt, 0, 1];
      d -= Lb;
      if (d < Ls) { const a = Math.PI / 2 - d / rt; return [cx2 + rt * Math.cos(a), cy + rt * Math.sin(a), Math.cos(a), Math.sin(a)]; }
      d -= Ls;
      if (d < Lb) return [cx2 - d, cy - rt, 0, -1];
      d -= Lb; const a = -Math.PI / 2 - d / rt; return [cx1 + rt * Math.cos(a), cy + rt * Math.sin(a), Math.cos(a), Math.sin(a)];
    };
    const nearest = (x, y) => { let best = 0, bd = Infinity; for (let i = 1; i <= 400; i++) { const p = at(i / 400), dd = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (dd < bd) { bd = dd; best = i / 400; } } return [best, Math.sqrt(bd)]; };
    const toCv = (e) => { const b = cv.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * cv.width, ((e.clientY - b.top) / b.height) * cv.height]; };
    let drag = -1;
    cv.addEventListener("pointerdown", (e) => {
      if (!geo) return;
      const [x, y] = toCv(e);
      let pick = -1, pd = Infinity;
      heads.forEach((h, i) => { const p = at(h.pos), off = geo.H * 0.13, hx = p[0] + p[2] * off, hy = p[1] + p[3] * off, dd = Math.hypot(hx - x, hy - y); if (dd < pd) { pd = dd; pick = i; } });
      if (pd > geo.H * 0.16) { const [s, d] = nearest(x, y); if (d > geo.H * 0.15) return; pick = heads.reduce((b, h, i) => (Math.abs(h.pos - s) < Math.abs(heads[b].pos - s) ? i : b), 0); }
      e.preventDefault(); drag = pick; cv.setPointerCapture(e.pointerId); cv.classList.add("is-drag");
      if (!heads[pick].on) { onEls[pick].value = "on"; onEls[pick].dispatchEvent(new Event("change", { bubbles: true })); }
    });
    cv.addEventListener("pointermove", (e) => {
      if (drag < 0) return;
      const [x, y] = toCv(e); let [s] = nearest(x, y);
      if (syncSel.value === "on") s = Math.round(s * 16) / 16 || 1; // synced: heads land on sixteenths of the loop
      else if (s < 0.03) s = s < 0.015 ? 1 : 0.03;
      posEls[drag].value = String(Math.round(s * 100)); posEls[drag].dispatchEvent(new Event("input", { bubbles: true }));
    });
    const up = () => { drag = -1; cv.classList.remove("is-drag"); };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    let spin = 0, run = 0, last = performance.now();
    const HASH = Array.from({ length: 90 }, (_, j) => [((j * 0.618034) % 1), ((j * 0.37 + 0.13) % 1) * 2 - 1]);
    (function draw() {
      requestAnimationFrame(draw);
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      const loud = view.bins ? view.bins.some((b) => b > 0.002) : false;
      if (AudioCore.idle(w) || !cv.clientWidth || AudioCore.resting(cv, !loud && drag < 0 && now - splicedAt > 800)) return;
      const [W, H] = AudioCore.fit(cv); geo = shape(W, H);
      const { r, rt, cy, cx1, cx2 } = geo, k = H / 144, len = view.len || st.len;
      if (loud) { spin += dt * Math.min(9, geo.P / len / r * 0.12); run += dt / len; }
      g2.clearRect(0, 0, W, H);
      // reels
      for (const cx of [cx1, cx2]) {
        g2.fillStyle = "#26262c"; g2.beginPath(); g2.arc(cx, cy, r, 0, 6.2832); g2.fill();
        g2.strokeStyle = "#3b3b43"; g2.lineWidth = 2 * k; g2.stroke();
        g2.strokeStyle = "#55555e"; g2.lineWidth = 3 * k;
        for (let i = 0; i < 3; i++) { const a = spin + (i * 6.2832) / 3; g2.beginPath(); g2.moveTo(cx + Math.cos(a) * r * 0.25, cy + Math.sin(a) * r * 0.25); g2.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); g2.stroke(); }
        g2.fillStyle = "#101013"; g2.beginPath(); g2.arc(cx, cy, r * 0.2, 0, 6.2832); g2.fill();
      }
      // the tape, scuffed as it ages
      const tw = 7 * k;
      g2.strokeStyle = "#4b3121"; g2.lineWidth = tw; g2.beginPath();
      for (let i = 0; i <= 200; i++) { const p = at(i / 200); i ? g2.lineTo(p[0], p[1]) : g2.moveTo(p[0], p[1]); }
      g2.closePath(); g2.stroke();
      const nSp = Math.round(HASH.length * (view.wear || 0));
      g2.fillStyle = "rgba(10, 6, 4, 0.75)";
      for (let j = 0; j < nSp; j++) { const p = at(HASH[j][0] + run), o = HASH[j][1] * tw * 0.35; g2.fillRect(p[0] + p[2] * o - k, p[1] + p[3] * o - k, 2 * k, 2 * k); }
      // what is printed on it, travelling round from the record head
      if (view.bins) {
        let ref = 0.004; for (const v of view.bins) if (v > ref) ref = v; // drawn relative to the loudest on the tape
        const n = view.bins.length, up = [], dn = [];
        for (let m = 0; m < n; m++) {
          const s = (m * 0.005) / len; if (s > 1) break;
          const lv = Math.min(1, view.bins[(view.bi - m + n) % n] / ref) ** 1.3, p = at(s), half = tw * 0.46 * lv;
          up.push([p[0] + p[2] * half, p[1] + p[3] * half]); dn.push([p[0] - p[2] * half, p[1] - p[3] * half]);
        }
        if (up.length > 1) {
          g2.fillStyle = "rgba(255, 196, 102, 0.9)"; g2.beginPath();
          up.forEach(([x, y], i) => (i ? g2.lineTo(x, y) : g2.moveTo(x, y)));
          for (let i = dn.length - 1; i >= 0; i--) g2.lineTo(dn[i][0], dn[i][1]);
          g2.closePath(); g2.fill();
        }
      }
      // heads sit just outside the tape: the record head red, the playback heads cream with a light
      const head = (s, fill, edge, glow, label) => {
        const p = at(s), off = tw * 0.5 + 5 * k, hx = p[0] + p[2] * off, hy = p[1] + p[3] * off, ang = Math.atan2(p[3], p[2]);
        g2.save(); g2.translate(hx, hy); g2.rotate(ang);
        g2.fillStyle = fill; g2.strokeStyle = edge; g2.lineWidth = 1.5 * k;
        g2.beginPath(); g2.roundRect(-4 * k, -7 * k, 10 * k, 14 * k, 2 * k); if (fill !== "none") g2.fill(); g2.stroke();
        if (glow > 0.01) { g2.fillStyle = `rgba(120, 255, 140, ${Math.min(1, glow * 3).toFixed(3)})`; g2.beginPath(); g2.arc(9 * k, 0, 2.4 * k, 0, 6.2832); g2.fill(); }
        g2.restore();
        if (label) { g2.fillStyle = fill === "none" ? "#55555e" : "#bdb3a0"; g2.font = `${9 * k}px ui-monospace, monospace`; g2.textAlign = "center"; g2.textBaseline = "middle"; g2.fillText(label, hx + p[2] * 15 * k, hy + p[3] * 15 * k); }
      };
      const recLv = view.bins ? view.bins[view.bi] : 0;
      head(0, "#c8312b", "#ff6b5e", 0, "");
      if (recLv > 0.003) { const p = at(0); g2.fillStyle = `rgba(255, 70, 60, ${Math.min(0.6, recLv * 2).toFixed(3)})`; g2.beginPath(); g2.arc(p[0], p[1] + tw * 0.5 + 5 * k, 11 * k, 0, 6.2832); g2.fill(); }
      heads.forEach((h, i) => head(h.pos, h.on ? "#e6dcc4" : "none", h.on ? "#fff7e3" : "#4a4a52", h.on ? view.hl[i] || 0 : 0, String(i + 1)));
      const sp = (now - splicedAt) / 800;
      if (sp < 1) { const p = at(0.002); g2.strokeStyle = `rgba(255, 255, 255, ${(1 - sp).toFixed(3)})`; g2.lineWidth = 2 * k; g2.beginPath(); g2.moveTo(p[0] - 3 * k, p[1] - tw); g2.lineTo(p[0] + 3 * k, p[1] + tw); g2.stroke(); }
    })();
  }
  // Bounce: each sound drops a ball; the dotted arc is the pattern every ball will follow
  function initBounce(w, name) {
    const box = dryWet(w, name, "bounce.js", "pb-bounce"), st = { t0: 0.245, e: 0.74, tilt: 0, rise: false }, syncSel = w.querySelector("select[data-bn-sync]");
    let taps = [], balls = [], hue = 0;
    const COL = ["#ff8a3d", "#ffd23d", "#6ad1ff", "#ff5fa2", "#8cff7a"];
    box.onmsg = (d) => {
      if (d.taps) taps = d.taps;
      if (d.hit != null && taps.length) { balls.push({ at: performance.now() / 1000, lvl: d.hit, col: COL[hue++ % COL.length], taps }); if (balls.length > 10) balls.shift(); }
    };
    bindKnobs(w, name, {
      "bn-drop": (v) => { let lab; if (syncSel.value === "on") [lab, st.t0] = synced(v, 0.06, 1.5); else st.t0 = lerpExp(0.06, 1, v / 100); box.send({ t0: st.t0 }); return lab || fmtT(st.t0); },
      "bn-e": (v) => { st.e = 0.4 + (0.57 * v) / 100; box.send({ e: st.e }); return `${v}%`; },
      "bn-tilt": (v) => { st.tilt = (v - 50) / 50; box.send({ tilt: st.tilt }); return v === 50 ? "C" : `${st.tilt < 0 ? "L" : "R"} ${Math.round(Math.abs(st.tilt) * 100)}`; },
      "bn-mix": box.mix,
    });
    const sel = w.querySelector("[data-bn-dirsel]"), keys = w.querySelector("[data-bn-dir]");
    const setDir = (v) => { sel.value = v; st.rise = v === "rise"; keys.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v))); box.send({ rise: st.rise }); };
    keys.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && b.dataset.v !== sel.value) { sel.value = b.dataset.v; sel.dispatchEvent(new Event("change", { bubbles: true })); } });
    sel.addEventListener("change", () => setDir(sel.value));
    setDir(sel.value);
    syncSwitch(w, syncSel, w.querySelector("[data-bn-syncb]"), () => knobs[name]["bn-drop"].set(val[name]["bn-drop"]));
    const cv = w.querySelector("[data-bn-view]"), g2 = cv.getContext("2d");
    // where a ball is at time t after it drops: a fall from rest to the first landing, then arcs between landings
    const flight = (tp, t) => {
      const n = tp.length; if (!n) return null;
      let hmax = (tp[0].t * tp[0].t) / 2;
      for (let i = 1; i < n; i++) { const d = tp[i].t - tp[i - 1].t; hmax = Math.max(hmax, (d * d) / 8); }
      const T0 = tp[0].t, x0 = (1 - Math.abs(st.tilt)) * -0.4;
      if (t < T0) return { h: (T0 * T0 - t * t) / 2 / hmax, pan: x0 + (tp[0].p - x0) * (t / T0), k: -1 };
      for (let i = 1; i < n; i++) if (t < tp[i].t) { const d = tp[i].t - tp[i - 1].t, u = t - tp[i - 1].t; return { h: (u * (d - u)) / 2 / hmax, pan: tp[i - 1].p + (tp[i].p - tp[i - 1].p) * (u / d), k: i - 1 }; }
      return { h: 0, pan: tp[n - 1].p, k: n - 1, done: t - tp[n - 1].t };
    };
    (function draw() {
      requestAnimationFrame(draw);
      const now = performance.now() / 1000;
      balls = balls.filter((b) => !b.taps.length || now - b.at < b.taps[b.taps.length - 1].t + 0.6);
      if (AudioCore.idle(w) || !cv.clientWidth || AudioCore.resting(cv, !balls.length)) return;
      const [W, H] = AudioCore.fit(cv), k = H / 144;
      const floorY = H * 0.86, top = H * 0.1, X = (p) => W / 2 + p * W * 0.4, fy = (x) => floorY + st.tilt * (x - W / 2) * 0.1;
      const Y = (x, h, rad) => fy(x) - rad - h * (fy(x) - rad - top);
      g2.clearRect(0, 0, W, H);
      // the floor
      g2.strokeStyle = "#4a4a52"; g2.lineWidth = 2 * k; g2.beginPath(); g2.moveTo(W * 0.04, fy(W * 0.04)); g2.lineTo(W * 0.96, fy(W * 0.96)); g2.stroke();
      g2.strokeStyle = "rgba(74, 74, 82, 0.35)"; g2.lineWidth = 1 * k;
      for (let x = W * 0.06; x < W * 0.96; x += 10 * k) { g2.beginPath(); g2.moveTo(x, fy(x) + 2 * k); g2.lineTo(x - 5 * k, fy(x) + 7 * k); g2.stroke(); }
      // the pattern, dotted
      if (taps.length) {
        const end = taps[taps.length - 1].t; g2.fillStyle = "rgba(239, 230, 205, 0.28)";
        for (let i = 0; i <= 260; i++) { const f = flight(taps, (i / 260) * end); const x = X(f.pan); g2.beginPath(); g2.arc(x, Y(x, f.h, 3 * k), 1.1 * k, 0, 6.2832); g2.fill(); }
      }
      for (const b of balls) {
        const t = now - b.at, f = flight(b.taps, t); if (!f) continue;
        const rad = (5 + 6 * Math.sqrt(b.lvl)) * k, x = X(f.pan), y = Y(x, f.h, rad);
        // a ripple and a squash at each landing
        for (let i = 0; i < b.taps.length; i++) {
          const a = t - b.taps[i].t; if (a < 0 || a > 0.25) continue;
          const px = X(b.taps[i].p), q = a / 0.25;
          g2.strokeStyle = b.col; g2.globalAlpha = (1 - q) * Math.min(1, b.taps[i].g * 1.4); g2.lineWidth = 1.5 * k;
          g2.beginPath(); g2.ellipse(px, fy(px), rad * (1 + q * 2.5), rad * (0.25 + q * 0.5), 0, 0, 6.2832); g2.stroke(); g2.globalAlpha = 1;
        }
        const last = f.k >= 0 ? t - b.taps[f.k].t : 1, sq = last < 0.05 ? 1 - (1 - last / 0.05) * 0.35 : 1;
        g2.globalAlpha = f.done != null ? Math.max(0, 1 - f.done / 0.6) : 1;
        g2.fillStyle = b.col; g2.shadowColor = b.col; g2.shadowBlur = 10 * k;
        g2.beginPath(); g2.ellipse(x, y + rad * (1 - sq), rad / sq, rad * sq, 0, 0, 6.2832); g2.fill();
        g2.shadowBlur = 0; g2.fillStyle = "rgba(255, 255, 255, 0.5)"; g2.beginPath(); g2.arc(x - rad * 0.35, y - rad * 0.35 + rad * (1 - sq), rad * 0.28, 0, 6.2832); g2.fill();
        g2.globalAlpha = 1;
      }
    })();
  }
  // the Filter: a four-pole ladder with saturating resonance (public/dsp/ladder.js); the browser's own
  // filter stands in until it has loaded
  let ladderReady = null;
  const ladderLoad = () => ladderReady || (ladderReady = ctx.audioWorklet.addModule((space.dataset.dsp || "/dsp/") + "ladder.js"));
  function initFilter(w, name) {
    const fIn = ctx.createGain(), biq = ctx.createBiquadFilter(), fOut = ctx.createGain();
    fIn.connect(biq).connect(fOut);
    AudioCore.register(name, { in: fIn, out: fOut });
    const st = { cut: 2000, res: 0.2, drive: 1, type: "lowpass" };
    let lad = null;
    const MODES = { lowpass: 0, highpass: 1, bandpass: 2 };
    const push = () => {
      biq.type = st.type; biq.frequency.setTargetAtTime(st.cut, ctx.currentTime, 0.02); biq.Q.setTargetAtTime(0.5 + st.res * 17, ctx.currentTime, 0.02);
      if (lad) { const t = ctx.currentTime; lad.parameters.get("cutoff").setValueAtTime(st.cut, t); lad.parameters.get("res").setValueAtTime(st.res, t); lad.parameters.get("drive").setValueAtTime(st.drive, t); lad.parameters.get("mode").setValueAtTime(MODES[st.type], t); }
    };
    ladderLoad().then(() => {
      lad = new AudioWorkletNode(ctx, "pb-ladder", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      push(); fIn.disconnect(biq); fIn.connect(lad).connect(fOut);
    }).catch(() => {});
    bindKnobs(w, name, {
      "filter-cut": (v) => { st.cut = lerpExp(40, 18000, v / 100); push(); return st.cut < 1000 ? `${Math.round(st.cut)} Hz` : `${(st.cut / 1000).toFixed(1)} k`; },
      "filter-res": (v) => { st.res = v / 100; push(); return `${v}%`; },
      "filter-drive": (v) => { st.drive = 0.7 + Math.pow(v / 100, 1.5) * 7; push(); return `${Math.round(20 * Math.log10(st.drive / 0.7))} dB`; },
    });
    // type: three push buttons (a hidden menu keeps saved patches and MIDI learn working)
    const sel = w.querySelector("[data-pb-ftype]"), keys = w.querySelector("[data-pb-fkeys]");
    const setType = (t) => { st.type = t; sel.value = t; val[name].ftype = t; keys.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === t))); push(); };
    keys.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setType(b.dataset.v); });
    sel.addEventListener("change", () => setType(sel.value));
    setType(sel.value);
    filters[name] = { set: setType };
  }
  // Audio In: a microphone or an interface input, with the browser's voice processing off
  function initAudioIn(w, name) {
    const gain = ctx.createGain(), out = ctx.createGain(), ana = ctx.createAnalyser(), td2 = new Float32Array(512);
    ana.fftSize = 512; gain.connect(out); gain.connect(ana);
    AudioCore.register(name, { out });
    const sel = w.querySelector("[data-pb-ain]"), meter = w.querySelector("[data-pb-ain-meter]");
    let stream = null, src = null, lvl = 0;
    async function devices() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
      const keep = sel.value, list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
      sel.replaceChildren(new Option("Off", ""), new Option("Default input", "default"), ...list.filter((d) => d.deviceId && d.deviceId !== "default").map((d, i) => new Option(d.label || `Input ${i + 1}`, d.deviceId)));
      sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
    }
    async function open(id) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (src) src.disconnect();
      stream = src = null;
      if (!id) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { sel.options[0].textContent = "No audio input here"; sel.value = ""; return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id === "default" ? undefined : { exact: id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
      } catch { sel.value = ""; sel.options[0].textContent = "Input blocked"; return; }
      await AudioCore.wake();
      src = ctx.createMediaStreamSource(stream); src.connect(gain);
      devices();
    }
    sel.addEventListener("pointerdown", devices);
    sel.addEventListener("change", () => open(sel.value));
    // the round trip: a few short clicks out of the speakers, heard back through the input; tape decks can make it up
    const calBtn = w.querySelector("[data-pb-cal]"), latOut = w.querySelector("[data-pb-lat]");
    const showLat = () => { const v = localStorage.getItem("patchbay-latency"); latOut.textContent = v ? `${Math.round(+v)} ms` : ""; };
    showLat();
    calBtn.addEventListener("click", async () => {
      await AudioCore.wake();
      let s = stream, temp = null;
      if (!s) { try { temp = s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch { latOut.textContent = "No input"; return; } }
      calBtn.disabled = true; latOut.textContent = "\u2026";
      try {
        await tapeCapLoad(capBase());
        const SRr = ctx.sampleRate, src2 = ctx.createMediaStreamSource(s), cap = new AudioWorkletNode(ctx, "tape-cap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] }), mute = ctx.createGain();
        mute.gain.value = 0; src2.connect(cap); cap.connect(mute).connect(ctx.destination);
        const chunks = [], t0 = ctx.currentTime + 0.15, f0 = Math.round(t0 * SRr), times = [0.3, 0.8, 1.3].map((d) => t0 + d);
        cap.port.onmessage = (e) => chunks.push(e.data); cap.port.postMessage(f0);
        for (const at of times) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 2000; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.6, at + 0.001); g.gain.setValueAtTime(0.6, at + 0.006); g.gain.linearRampToValueAtTime(0, at + 0.008); o.connect(g).connect(AudioCore.master()); o.start(at); o.stop(at + 0.02); }
        await new Promise((r) => setTimeout(r, (t0 + 1.9 - ctx.currentTime) * 1000));
        cap.port.postMessage(Infinity); await new Promise((r) => setTimeout(r, 120));
        src2.disconnect(); cap.disconnect();
        const n = Math.round(1.9 * SRr), x = new Float32Array(n);
        for (const c of chunks) { const o = c.t - f0; for (let i = 0; i < c.l.length; i++) { const j = o + i; if (j >= 0 && j < n) x[j] = (c.l[i] + c.r[i]) / 2; } }
        let nf = 0; for (let i = 0; i < Math.round(0.25 * SRr); i++) nf = Math.max(nf, Math.abs(x[i]));
        const thr = Math.max(0.01, nf * 4), lats = [];
        for (const at of times) { const s0 = Math.round((at - t0) * SRr); for (let i = s0; i < Math.min(n, s0 + Math.round(0.45 * SRr)); i++) if (Math.abs(x[i]) > thr) { lats.push(((i - s0) / SRr) * 1000); break; } }
        if (lats.length < 2) latOut.textContent = "No click heard";
        else { lats.sort((a, b) => a - b); localStorage.setItem("patchbay-latency", String(lats[Math.floor(lats.length / 2)])); showLat(); }
      } finally { calBtn.disabled = false; if (temp) temp.getTracks().forEach((t) => t.stop()); }
    });
    bindKnobs(w, name, { "ain-gain": (v) => { const g = Math.pow(v / 50, 2); gain.gain.setTargetAtTime(g, ctx.currentTime, 0.02); return g ? `${(20 * Math.log10(g)).toFixed(0)} dB` : "-inf"; } });
    (function draw() {
      requestAnimationFrame(draw);
      if (AudioCore.idle(w) || !meter.clientWidth || AudioCore.resting(meter, !stream && lvl < 0.002)) return;
      ana.getFloatTimeDomainData(td2);
      let pk = 0; for (const x of td2) pk = Math.max(pk, Math.abs(x));
      const lv = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 48) / 48)); lvl = Math.max(lv, lvl * 0.9);
      const [W, H] = AudioCore.fit(meter), segs = 16, g = meter.getContext("2d"), sw = (W - 4) / segs;
      g.fillStyle = "#0c0c10"; g.fillRect(0, 0, W, H);
      for (let k = 0; k < segs; k++) { const on = (k + 1) / segs <= lvl + 0.001, hot = k >= segs - 2; g.fillStyle = on ? (hot ? "#ff3b2f" : "#34d058") : hot ? "rgba(255,59,47,0.14)" : "rgba(52,208,88,0.12)"; g.fillRect(2 + k * sw + 1, 2, sw - 2, H - 4); }
    })();
  }
  AudioCore.defineType("Audio In", initAudioIn);
  const capBase = () => (document.querySelector("[data-tape]") || { dataset: {} }).dataset.tape || "/tape/";

  // ---------- modulation sources: LFO and Envelope (values read by the modulation clock below) ----------
  const modSources = {};
  const DIVS = [["4 bars", 16], ["2 bars", 8], ["1 bar", 4], ["1/2", 2], ["1/4", 1], ["1/8", 0.5], ["1/16", 0.25]];
  const lfoHz = (v) => 0.02 * Math.pow(1000, v / 100);
  const envMs = (v) => 2 * Math.pow(2000, v / 100);
  const fmtMs = (m) => (m < 1000 ? `${Math.round(m)} ms` : `${(m / 1000).toFixed(1)} s`);
  function modView(cv, fn, dot, color) {
    if (AudioCore.idle(cv) || !cv.clientWidth) return;
    const [W, H] = AudioCore.fit(cv), g = cv.getContext("2d"), y = (v) => H / 2 - v * (H / 2 - 6);
    g.clearRect(0, 0, W, H);
    g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 1; g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
    g.strokeStyle = color; g.lineWidth = 2.5; g.beginPath();
    for (let i = 0; i <= 160; i++) { const x = i / 160; i ? g.lineTo(x * W, y(fn(x))) : g.moveTo(0, y(fn(0))); }
    g.stroke();
    if (dot) { g.fillStyle = "#fff"; g.beginPath(); g.arc(dot[0] * W, y(dot[1]), 6, 0, 7); g.fill(); }
  }
  function initLFO(w, name) {
    const st = { rate: 40, depth: 50, shape: "sine", sync: false, ph: 0, last: performance.now(), cyc: 0, sh0: 0, sh1: Math.random() * 2 - 1, p: 0, out: 0 };
    const sel = w.querySelector("[data-lfo-shape]"), syncBtn = w.querySelector("[data-lfo-sync]"), view = w.querySelector("[data-mod-view]");
    const div = () => DIVS[Math.round((st.rate / 100) * (DIVS.length - 1))];
    bindKnobs(w, name, { "lfo-rate": (v) => { st.rate = v; return st.sync ? div()[0] : `${lfoHz(v).toFixed(lfoHz(v) < 1 ? 2 : 1)} Hz`; }, "lfo-depth": (v) => { st.depth = v; return `${v}%`; } });
    sel.addEventListener("change", () => { st.shape = sel.value; });
    syncBtn.addEventListener("click", () => { st.sync = !st.sync; syncBtn.setAttribute("aria-pressed", String(st.sync)); knobs[name]["lfo-rate"].set(st.rate); });
    const DEMO = [0.6, -0.3, 0.9, -0.8, 0.2, -0.5, 0.7, -0.1];
    const shapeAt = (p, a = st.sh0, b = st.sh1) => {
      switch (st.shape) {
        case "tri": return 1 - 4 * Math.abs(p - 0.5);
        case "square": return p < 0.5 ? 1 : -1;
        case "saw": return 2 * p - 1;
        case "sh": return b;
        case "smooth": return a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * p));
        default: return Math.sin(2 * Math.PI * p);
      }
    };
    function value(now) {
      let p, cyc;
      if (st.sync) { const tr = AudioCore.transport(), beats = ((tr.playing ? now - tr.start : now) / 60000) * tr.bpm, d = div()[1]; cyc = Math.floor(beats / d); p = beats / d - cyc; }
      else { st.ph += ((now - st.last) / 1000) * lfoHz(st.rate); cyc = Math.floor(st.ph); p = st.ph - cyc; }
      st.last = now;
      if (cyc !== st.cyc) { st.cyc = cyc; st.sh0 = st.sh1; st.sh1 = Math.random() * 2 - 1; }
      st.p = p; return (st.out = shapeAt(p));
    }
    modSources[name] = { value, depth: () => st.depth / 100, uni: false };
    (function draw() {
      requestAnimationFrame(draw);
      const random = st.shape === "sh" || st.shape === "smooth";
      modView(view, (x) => (random ? (st.shape === "sh" ? DEMO[Math.min(7, Math.floor(x * 8))] : (() => { const i = Math.min(7, Math.floor(x * 8)), f = x * 8 - i; return DEMO[i] + (DEMO[(i + 1) % 8] - DEMO[i]) * (0.5 - 0.5 * Math.cos(Math.PI * f)); })()) : shapeAt(x)) * (0.3 + 0.7 * st.depth / 100), [st.p, st.out * (0.3 + 0.7 * st.depth / 100)], "#5fe0c0");
    })();
  }
  function initEnv(w, name) {
    const st = { a: 10, d: 35, s: 60, r: 40, depth: 80, level: 0, stage: "idle", t0: 0, from: 0, gates: 0 };
    const view = w.querySelector("[data-mod-view]");
    bindKnobs(w, name, {
      "env-a": (v) => { st.a = v; return fmtMs(envMs(v)); }, "env-d": (v) => { st.d = v; return fmtMs(envMs(v)); },
      "env-s": (v) => { st.s = v; return `${v}%`; }, "env-r": (v) => { st.r = v; return fmtMs(envMs(v)); }, "env-depth": (v) => { st.depth = v; return `${v}%`; },
    });
    const go = (stage, now) => { st.from = st.level; st.stage = stage; st.t0 = now; };
    AudioCore.register(name, { midiIn(m) {
      const now = performance.now();
      if (m.type === "on") { st.gates++; go("a", now); }
      else if (m.type === "off") { st.gates = Math.max(0, st.gates - 1); if (!st.gates) go("r", now); }
      else if (m.type === "panic") { st.gates = 0; go("r", now); }
    } });
    function value(now) {
      const t = now - st.t0;
      if (st.stage === "a") { const A = envMs(st.a); st.level = st.from + (1 - st.from) * Math.min(1, t / A); if (t >= A) go("d", now); }
      else if (st.stage === "d") { const D = envMs(st.d), S = st.s / 100; st.level = 1 - (1 - S) * Math.min(1, t / D); if (t >= D) st.stage = "s"; }
      else if (st.stage === "s") st.level = st.s / 100;
      else if (st.stage === "r") { st.level = st.from * (1 - Math.min(1, t / envMs(st.r))); if (t >= envMs(st.r)) st.stage = "idle"; }
      else st.level = 0;
      return st.level;
    }
    modSources[name] = { value, depth: () => st.depth / 100, uni: true };
    (function draw() {
      requestAnimationFrame(draw);
      // the shape: attack, decay, a held sustain, release (time drawn on a soft log scale)
      const A = Math.log1p(envMs(st.a)), D = Math.log1p(envMs(st.d)), R = Math.log1p(envMs(st.r)), Hd = (A + D + R) * 0.35, T = A + D + Hd + R, S = st.s / 100;
      const at = (x) => { const t = x * T; if (t < A) return t / A; if (t < A + D) return 1 - (1 - S) * ((t - A) / D); if (t < A + D + Hd) return S; return S * (1 - (t - A - D - Hd) / R); };
      modView(view, (x) => at(x) * 2 - 1, st.stage === "idle" ? null : [st.stage === "a" ? (A * Math.min(1, st.level)) / T : st.stage === "d" ? (A + D * 0.5) / T : st.stage === "s" ? (A + D + Hd * 0.5) / T : (A + D + Hd + R * 0.5) / T, st.level * 2 - 1], "#5fe0c0");
    })();
  }
  // a vintage oscilloscope: phosphor with persistence and glow, a graticule; wave, dual, X/Y or spectrum;
  // it shows its input jack or listens in on any module's output
  const PHOSPHOR = { green: [77, 255, 122], amber: [255, 176, 0], ice: [111, 216, 255], white: [232, 240, 255], rose: [255, 105, 150] };
  function initScope(w, name) {
    const input = ctx.createGain(), out = ctx.createGain(), probe = ctx.createGain(), split = ctx.createChannelSplitter(2), an = [ctx.createAnalyser(), ctx.createAnalyser()];
    probe.channelCount = 2; probe.channelCountMode = "explicit"; probe.channelInterpretation = "speakers";
    an.forEach((x, i) => { x.fftSize = 8192; x.smoothingTimeConstant = 0.75; split.connect(x, i); });
    input.connect(out); input.connect(probe); probe.connect(split);
    AudioCore.register(name, { in: input, out });
    const cv = w.querySelector("[data-scope]"), srcBtn = w.querySelector("[data-scope-src]"), srcName = w.querySelector("[data-scope-srcname]"), pop = w.querySelector("[data-scope-pop]");
    // its settings (the gear): phosphor colour, persistence, graticule; kept for this scope
    const SKEY = "patchbay-scope:" + name, look = { mode: "wave", color: "green", persist: "medium", grid: "on" };
    try { Object.assign(look, JSON.parse(localStorage.getItem(SKEY) || "{}")); } catch {}
    const keep = () => localStorage.setItem(SKEY, JSON.stringify(look));
    const modeKeys = w.querySelector("[data-scope-mode]");
    const lightMode = () => modeKeys.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === look.mode)));
    modeKeys.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; look.mode = b.dataset.v; lightMode(); keep(); clean = false; });
    lightMode();
    const gear = w.querySelector("[data-mod-set]");
    if (gear) {
      const menu = document.createElement("div"), sw = (v, css, t) => `<button type="button" class="pb__phsw" data-o="color" data-v="${v}" title="${t}" aria-label="${t}" style="--ph: ${css}"></button>`;
      const seg = (k, list) => `<div class="pb__seg" data-o="${k}">${list.map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join("")}</div>`;
      menu.className = "pb__set pb__set--mod pb__set--scope"; menu.hidden = true;
      menu.innerHTML = `<div class="pb__set-row"><span>Phosphor</span><div class="pb__phsws">${sw("green", "#4dff7a", "Green")}${sw("amber", "#ffb000", "Amber")}${sw("ice", "#6fd8ff", "Ice")}${sw("white", "#e8f0ff", "White")}${sw("rose", "#ff6996", "Rose")}${sw("spectrum", "linear-gradient(90deg, #8b00ff, #3b4cff, #00c8ff, #3dff6a, #fff200, #ff8a00, #ff2a2a)", "Spectrum")}</div></div>
        <div class="pb__set-row"><span>Persistence</span>${seg("persist", [["short", "Short"], ["medium", "Medium"], ["long", "Long"]])}</div>
        <div class="pb__set-row"><span>Graticule</span>${seg("grid", [["on", "On"], ["off", "Off"]])}</div>`;
      w.append(menu);
      const sync = () => menu.querySelectorAll("[data-o]").forEach((el) => { if (el.tagName === "BUTTON") el.setAttribute("aria-pressed", String(look.color === el.dataset.v)); else el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(look[el.dataset.o] === x.dataset.v))); });
      menu.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; const k = b.dataset.o || b.parentElement.dataset.o; look[k] = b.dataset.v; sync(); keep(); clean = false; });
      gear.addEventListener("click", () => { menu.hidden = !menu.hidden; gear.setAttribute("aria-pressed", String(!menu.hidden)); if (!menu.hidden) sync(); });
      document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target) && !gear.contains(e.target)) { menu.hidden = true; gear.setAttribute("aria-pressed", "false"); } });
    }
    const L = new Float32Array(8192), R = new Float32Array(8192), FL = new Float32Array(4096), FR = new Float32Array(4096);
    // it sizes itself: the height follows the level, the time shows about three cycles of the pitch.
    // Scroll on the screen for the height, drag sideways for the time; double-click for auto again.
    const st = { k: 1, n: 1024, manK: null, manN: null, shownAt: 0 };
    const pitchSpan = (buf) => {
      // the first strong peak of the autocorrelation (on every 2nd sample) is one period
      const M = 2048, step = 2; let r0 = 0; for (let i = 0; i < M; i += step) r0 += buf[i] * buf[i];
      if (r0 < 1e-6) return null;
      let prev = r0, best = 0, bl = 0, rising = false;
      for (let lag = 24; lag < 1600; lag += 2) {
        let r = 0; for (let i = 0; i < M; i += step) r += buf[i] * buf[i + lag];
        if (r > prev) rising = true;
        else if (rising && prev > r0 * 0.45) { best = lag - 2; bl = prev; break; }
        prev = r;
      }
      return best && bl ? best : null;
    };
    const mono = new Float32Array(8192);
    cv.addEventListener("wheel", (e) => { e.preventDefault(); st.manK = Math.max(0.05, Math.min(60, (st.manK || st.k) * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); st.shownAt = performance.now(); clean = false; }, { passive: false });
    let dragX = null;
    cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); dragX = { x: e.clientX, n: st.manN || st.n }; });
    cv.addEventListener("pointermove", (e) => { if (!dragX) return; st.manN = Math.round(Math.max(64, Math.min(8000, dragX.n * Math.pow(2, (dragX.x - e.clientX) / 80)))); st.shownAt = performance.now(); clean = false; });
    ["pointerup", "pointercancel"].forEach((t) => cv.addEventListener(t, () => { dragX = null; }));
    cv.addEventListener("dblclick", () => { st.manK = st.manN = null; st.shownAt = performance.now(); clean = false; });
    let tapped = null;
    // what it shows: its input jack, or any module's output (a panel of buttons)
    function setSrc(v) {
      if (tapped) AudioCore.untap(tapped, probe); else { try { input.disconnect(probe); } catch {} }
      tapped = v || null;
      if (tapped) AudioCore.tap(tapped, probe); else input.connect(probe);
      srcName.textContent = tapped || "Input";
    }
    srcBtn.addEventListener("click", () => {
      if (!pop.hidden) { pop.hidden = true; return; }
      const list = ["", ...AudioCore.modules().filter((n) => n !== name && AudioCore.module(n).out && !(winOf(n) && winOf(n).hidden))];
      pop.innerHTML = list.map((n) => `<button type="button" data-src="${n}" aria-pressed="${(tapped || "") === n}">${n || "Input jack"}</button>`).join("");
      pop.hidden = false;
    });
    pop.addEventListener("click", (e) => { const b = e.target.closest("[data-src]"); if (!b) return; setSrc(b.dataset.src); pop.hidden = true; });
    document.addEventListener("pointerdown", (e) => { if (!pop.hidden && !pop.contains(e.target) && !srcBtn.contains(e.target)) pop.hidden = true; });
    let clean = true;
    (function draw() {
      requestAnimationFrame(draw);
      if (AudioCore.idle(cv) || !cv.clientWidth) return;
      an[0].getFloatTimeDomainData(L); an[1].getFloatTimeDomainData(R);
      let pk = 0; for (let i = 0; i < 8192; i += 8) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
      if (AudioCore.resting(cv, pk < 1e-4 && clean)) return;
      for (let i = 0; i < 8192; i++) mono[i] = (L[i] + R[i]) / 2;
      if (pk > 1e-4) {
        // height: up fast, down slowly
        const target = Math.max(0.25, Math.min(40, 0.85 / pk));
        st.k += (target - st.k) * (target < st.k ? 0.35 : 0.04);
        const per = look.mode === "wave" || look.mode === "dual" ? pitchSpan(mono) : null, nT = per ? Math.max(192, Math.min(6000, per * 3)) : 2048;
        st.n += (nT - st.n) * 0.15;
      }
      const amp = () => st.manK || st.k, span = () => Math.round(st.manN || st.n);
      const [W, H] = AudioCore.fit(cv), g = cv.getContext("2d"), rainbow = look.color === "spectrum", c = rainbow ? [200, 210, 255] : PHOSPHOR[look.color] || PHOSPHOR.green, rgb = (a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`, k = amp(), mode = look.mode;
      // the beam fades rather than vanishing: persistence
      g.globalCompositeOperation = "source-over"; g.shadowBlur = 0;
      g.fillStyle = `rgba(4,8,6,${{ short: 0.6, medium: 0.34, long: 0.16 }[look.persist] || 0.34})`; g.fillRect(0, 0, W, H);
      // graticule: 10 by 8, the axes with small ticks
      g.lineWidth = 1; g.strokeStyle = rgb(look.grid === "off" ? 0 : 0.1); g.beginPath();
      for (let i = 1; i < 10; i++) { const x = Math.round((W * i) / 10) + 0.5; g.moveTo(x, 0); g.lineTo(x, H); }
      for (let i = 1; i < 8; i++) { const y = Math.round((H * i) / 8) + 0.5; g.moveTo(0, y); g.lineTo(W, y); }
      g.stroke();
      g.strokeStyle = rgb(look.grid === "off" ? 0 : 0.2); g.beginPath();
      for (let i = 0; i <= 50; i++) { const x = (W * i) / 50; g.moveTo(x, H / 2 - 3); g.lineTo(x, H / 2 + 3); }
      for (let i = 0; i <= 40; i++) { const y = (H * i) / 40; g.moveTo(W / 2 - 3, y); g.lineTo(W / 2 + 3, y); }
      g.stroke();
      // the trace, glowing
      g.globalCompositeOperation = "lighter"; g.lineJoin = "round";
      // Spectrum: the trace runs through the colours of visible light (along the time axis, or by frequency)
      let ink = rgb(0.85);
      if (rainbow) { const gr = mode === "xy" ? g.createLinearGradient(0, H, W, 0) : g.createLinearGradient(0, 0, W, 0); ["#8b00ff", "#3b4cff", "#00c8ff", "#3dff6a", "#fff200", "#ff8a00", "#ff2a2a"].forEach((col, i) => gr.addColorStop(i / 6, col)); ink = gr; }
      // the colours of light keep their hue: no white core, no adding up
      if (rainbow) g.globalCompositeOperation = "source-over";
      const beam = (path) => {
        g.shadowColor = rainbow ? "rgba(160,160,255,0.35)" : rgb(0.9); g.shadowBlur = rainbow ? 8 : 14; g.strokeStyle = ink; g.lineWidth = rainbow ? 2 : 2.4; g.beginPath(); path(); g.stroke(); g.shadowBlur = 0;
        if (!rainbow) { g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 1; g.beginPath(); path(); g.stroke(); }
      };
      const N = span();
      let s0 = 0; for (let i = 1; i < 8192 - N; i++) if (L[i - 1] + R[i - 1] < 0 && L[i] + R[i] >= 0) { s0 = i; break; } // steady on a rising zero crossing
      if (mode === "xy") {
        // X/Y, turned so mono stands straight up: side across, mid up
        const n = Math.min(N * 2, 4096), sc = Math.min(W, H) * 0.42 * k;
        beam(() => { for (let i = 0; i < n; i++) { const x = W / 2 + ((L[i] - R[i]) / Math.SQRT2) * sc, y = H / 2 - ((L[i] + R[i]) / Math.SQRT2) * sc; i ? g.lineTo(x, y) : g.moveTo(x, y); } });
      } else if (mode === "spectrum") {
        an[0].getFloatFrequencyData(FL); an[1].getFloatFrequencyData(FR);
        const ny = ctx.sampleRate / 2;
        beam(() => { for (let x = 0; x <= W; x += 2) { const f = 20 * Math.pow(1000, x / W), i = Math.min(4095, Math.round((f / ny) * 4096)), db = (FL[i] + FR[i]) / 2 + 20 * Math.log10(k), y = H - Math.max(0, Math.min(1, (db + 100) / 100)) * (H - 6) - 3; x ? g.lineTo(x, y) : g.moveTo(x, y); } });
      } else if (mode === "dual") {
        for (const [buf, mid] of [[L, H * 0.27], [R, H * 0.73]]) beam(() => { for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * W, y = mid - buf[s0 + i] * k * H * 0.22; i ? g.lineTo(x, y) : g.moveTo(x, y); } });
      } else {
        beam(() => { for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * W, y = H / 2 - ((L[s0 + i] + R[s0 + i]) / 2) * k * H * 0.45; i ? g.lineTo(x, y) : g.moveTo(x, y); } });
      }
      g.globalCompositeOperation = "source-over";
      // a small readout after a change: AUTO, or the height and time set by hand
      const since = performance.now() - st.shownAt;
      if (since < 1800) {
        g.globalAlpha = Math.min(1, (1800 - since) / 500); g.fillStyle = rainbow ? "#c8d2ff" : rgb(0.9); g.font = `${Math.round(H / 22)}px ui-monospace, monospace`; g.textAlign = "right";
        g.fillText(st.manK || st.manN ? `\u00d7${amp().toFixed(1)}  ${((span() / ctx.sampleRate) * 1000).toFixed(1)} ms` : "AUTO", W - 14, H / 14 + 8);
        g.globalAlpha = 1; clean = false;
      } else clean = pk < 1e-4;
    })();
  }
  AudioCore.defineType("LFO", initLFO);
  AudioCore.defineType("Envelope", initEnv);
  AudioCore.defineType("Scope", initScope);
  // Master: the mix bus. Low and Air shelves, Glue (a bus compressor: low ratio, slow attack, auto-ish
  // release, so it holds a mix together without squashing it), Width (mid and side), Drive (soft, 4x)
  function initMaster(w, name) {
    const input = ctx.createGain(), out = ctx.createGain();
    const low = ctx.createBiquadFilter(), air = ctx.createBiquadFilter(), glue = ctx.createDynamicsCompressor(), makeup = ctx.createGain();
    low.type = "lowshelf"; low.frequency.value = 110; air.type = "highshelf"; air.frequency.value = 9000;
    glue.ratio.value = 2; glue.attack.value = 0.03; glue.release.value = 0.25; glue.knee.value = 6;
    // width: mid = (L+R)/2, side = (L-R)/2 times the width, back to L = mid+side, R = mid-side
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2), mid = ctx.createGain(), side = ctx.createGain(), sideW = ctx.createGain(), inv = ctx.createGain();
    input.channelCount = 2; input.channelCountMode = "explicit"; input.channelInterpretation = "speakers";
    mid.gain.value = 0.5; inv.gain.value = -1;
    const sL = ctx.createGain(), sR = ctx.createGain(); sL.gain.value = 0.5; sR.gain.value = -0.5;
    const drive = ctx.createWaveShaper(), pre = ctx.createGain(), post = ctx.createGain();
    drive.oversample = "4x";
    input.connect(low).connect(air).connect(glue).connect(makeup).connect(split);
    split.connect(mid, 0); split.connect(mid, 1); split.connect(sL, 0); split.connect(sR, 1);
    sL.connect(side); sR.connect(side); side.connect(sideW);
    mid.connect(merge, 0, 0); mid.connect(merge, 0, 1); sideW.connect(merge, 0, 0); sideW.connect(inv).connect(merge, 0, 1);
    const room = ctx.createGain(); room.gain.value = 1 / 4;
    merge.connect(pre).connect(room).connect(drive).connect(post).connect(out);
    AudioCore.register(name, { in: input, out });
    const ease = (prm, v) => prm.setTargetAtTime(v, ctx.currentTime, 0.03);
    const curve = (amt) => { const n = 4096, c = new Float32Array(n), k = 1 + amt * 5; for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 4; c[i] = Math.tanh(k * x) / Math.tanh(k); } return c; };
    bindKnobs(w, name, {
      "m-low": (v) => { const g = ((v - 50) / 50) * 6; ease(low.gain, g); return `${g > 0 ? "+" : ""}${g.toFixed(1)} dB`; },
      "m-air": (v) => { const g = ((v - 50) / 50) * 6; ease(air.gain, g); return `${g > 0 ? "+" : ""}${g.toFixed(1)} dB`; },
      "m-glue": (v) => { const t = -(v / 100) * 22; glue.threshold.setTargetAtTime(t, ctx.currentTime, 0.05); ease(makeup.gain, Math.pow(10, (-t * 0.45) / 20)); return `${v}%`; },
      "m-width": (v) => { const wv = v / 50; ease(sideW.gain, wv); return `${Math.round(wv * 100)}%`; },
      "m-drive": (v) => { const a = v / 100; drive.curve = curve(a); ease(pre.gain, 1 + a * 1.5); ease(post.gain, 1 / (1 + a * 0.9)); return `${v}%`; },
    });
  }
  AudioCore.defineType("Master", initMaster);
  AudioCore.defineType("Delay", initDelay);
  AudioCore.defineType("Filter", initFilter);
  AudioCore.defineType("Tape Loop", initTapeLoop);
  AudioCore.defineType("Bounce", initBounce);
  // the windows on the page from the start (an embedded patcher may have only some of them)
  [["Audio In", initAudioIn], ["Delay", initDelay], ["Master", initMaster], ["LFO", initLFO], ["Filter", initFilter]].forEach(([n, f]) => { const w = $(`.pb__space > [data-pb-win='${n}']`); if (w) f(w, n); });
  for (const n of ["Tape Loop", "Bounce"]) { const w = $(`.pb__space > [data-pb-win='${n}']`); if (w && AudioCore.types[n]) AudioCore.types[n](w, n); }
  // Output: a fader for the master and a stereo meter
  const mSplit = ctx.createChannelSplitter(2), meterLR = [ctx.createAnalyser(), ctx.createAnalyser()];
  meterLR.forEach((a, i) => { a.fftSize = 1024; mSplit.connect(a, i); }); AudioCore.post().connect(mSplit);
  {
    const slot = $("[data-pb-ofader]"), cap = slot.firstElementChild, hidden = $("[data-pb-outvol]"), shown = $("[data-pb-outval]");
    let vol = 80;
    const setVol = (v, from) => {
      vol = Math.round(Math.max(0, Math.min(100, v)));
      const g = Math.pow(vol / 100, 2) * 1.5;
      AudioCore.master().gain.setTargetAtTime(g, ctx.currentTime, 0.02);
      cap.style.bottom = `calc(${vol}% - ${vol / 100} * 0.9rem)`; slot.setAttribute("aria-valuenow", vol);
      shown.textContent = g ? `${(20 * Math.log10(g)).toFixed(1)} dB` : "-inf";
      if (from !== "input") hidden.value = vol;
      val.Output = { "out-vol": vol };
    };
    knobs.Output = { "out-vol": { set: (v) => setVol(v), get: () => vol } };
    setVol(80);
    let drag = null;
    slot.addEventListener("pointerdown", (e) => { e.preventDefault(); slot.setPointerCapture(e.pointerId); const r = slot.getBoundingClientRect(); drag = { y: e.clientY, v: e.target === cap ? vol : ((r.bottom - e.clientY) / r.height) * 100, h: r.height }; setVol(drag.v); });
    slot.addEventListener("pointermove", (e) => { if (drag) setVol(drag.v + ((drag.y - e.clientY) / drag.h) * 100); });
    ["pointerup", "pointercancel"].forEach((t) => slot.addEventListener(t, () => { drag = null; }));
    slot.addEventListener("dblclick", () => setVol(80));
    slot.addEventListener("wheel", (e) => { e.preventDefault(); setVol(vol - Math.sign(e.deltaY) * 3); }, { passive: false });
    slot.addEventListener("keydown", (e) => { const d = { ArrowUp: 2, ArrowDown: -2 }[e.key]; if (d) { e.preventDefault(); setVol(vol + d); } });
    slot.addEventListener("ac-set", (e) => setVol(e.detail * 100));
    hidden.addEventListener("input", () => setVol(+hidden.value, "input")); // saved patches set it through here
  }

  // ---------- hardware MIDI: a keyboard or controller in, a synth or DAW out ----------
  const dummySel = () => { const s = document.createElement("select"); s.append(new Option("", "")); return s; };
  const inSel = $("[data-pb-midiin]") || dummySel(), outSel = $("[data-pb-midiout]") || dummySel(), inAct = $("[data-pb-midiin-act]") || document.createElement("i"), outAct = $("[data-pb-midiout-act]") || document.createElement("i");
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
    timed: true,
    midiIn(m) {
      if (!hwOut) return;
      const ch = Math.max(0, Math.min(15, (m.ch || 1) - 1));
      // stamped notes go out with a timestamp, so the device plays them on time
      const ts = m.at != null ? performance.now() + Math.max(0, (m.at - ctx.currentTime) * 1000) : undefined;
      if (m.type === "on") hwOut.send([0x90 | ch, m.note & 127, (m.vel || 100) & 127], ts);
      else if (m.type === "off") hwOut.send([0x80 | ch, m.note & 127, 0], ts);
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
  const wins = {};
  const offscreen = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("is-off", !e.isIntersecting)), { rootMargin: "200px 0px" });
  let z = 10, layout = { wins: {}, over: false };
  try { const s = JSON.parse(localStorage.getItem(LKEY) || "null"); if (s && s.wins) layout = s; } catch {}
  const narrow = () => space.clientWidth < 900;
  const saveLayout = () => localStorage.setItem(LKEY, JSON.stringify(layout));
  const st = (n) => (layout.wins[n] = layout.wins[n] || {});
  const shown = () => Object.keys(wins).filter((n) => !wins[n].hidden);
  function fit() {
    if (SOLO) { space.style.height = ""; return; }
    let b = 0;
    for (const w of Object.values(wins)) if (!w.hidden) b = Math.max(b, w.offsetTop + w.offsetHeight);
    space.style.height = b + GAP + "px";
    draw();
  }
  function setupWindow(name, w) {
    wins[name] = w; st(name).type = w.dataset.pbType;
    const head = w.querySelector("[data-pb-drag]");
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".pb__jack, button") || narrow()) return;
      if (e.shiftKey) { e.preventDefault(); select(name, !selected.has(name)); return; }
      if (!selected.has(name)) clearSel();
      e.preventDefault(); head.setPointerCapture(e.pointerId);
      w.style.zIndex = ++z;
      // a selection (or a rack just added) moves together
      const group = selected.has(name) ? [...selected].filter((n) => wins[n] && !wins[n].hidden) : [name];
      const sx = e.clientX, sy = e.clientY, ox = w.offsetLeft, oy = w.offsetTop, org = group.map((n) => [n, wins[n].offsetLeft - ox, wins[n].offsetTop - oy]);
      let moved = false;
      const move = (ev) => {
        if (!moved) { moved = true; remember(); }
        const snap = (v) => (prefs.snap ? Math.round(v / 10) * 10 : Math.round(v));
        const minX = Math.max(...org.map(([, dx]) => -dx)), maxX = Math.min(...org.map(([n, dx]) => space.clientWidth - wins[n].offsetWidth - dx)), minY = Math.max(...org.map(([, , dy]) => -dy));
        const x = Math.max(Math.max(0, minX), Math.min(maxX, snap(ox + ev.clientX - sx)));
        const y = Math.max(Math.max(0, minY), snap(oy + ev.clientY - sy));
        for (const [n, dx, dy] of org) put(n, x + dx, y + dy);
        fit();
      };
      const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); saveLayout(); };
      head.addEventListener("pointermove", move); head.addEventListener("pointerup", up);
    });
    const pow = w.querySelector("[data-pb-power]");
    if (pow) pow.addEventListener("click", () => { remember(); const on = w.classList.contains("is-bypassed"); if (on) AudioCore.wake(); power(name, on); saveLayout(); });
    const fold = w.querySelector("[data-pb-fold]"), close = w.querySelector("[data-pb-close]");
    fold.addEventListener("click", () => { remember(); const f = !w.classList.contains("is-folded"); w.classList.toggle("is-folded", f); fold.setAttribute("aria-pressed", String(f)); st(name).fold = f; saveLayout(); fit(); });
    if (close) close.addEventListener("click", () => closeWin(name));
    w.addEventListener("pointerenter", () => { hot = name; draw(); });
    w.addEventListener("pointerleave", () => { if (hot === name) { hot = null; draw(); } });
    new ResizeObserver(() => fit()).observe(w);
    offscreen.observe(w);
  }
  // the power button: off bypasses an effect and silences a source; the window and its jacks share it
  function power(n, on) {
    const w = wins[n]; if (!w) return;
    const names = new Set([n, ...[...w.querySelectorAll(".pb__jack")].map(jackName)]);
    w.classList.toggle("is-bypassed", !on);
    const b = w.querySelector("[data-pb-power]"); if (b) b.setAttribute("aria-pressed", String(on));
    names.forEach((x) => { if (!!AudioCore.isBypassed(x) === on) AudioCore.setBypass(x, !on); });
    if (on) delete st(n).off; else st(n).off = true;
    allBtn.setAttribute("aria-pressed", String(shown().some((x) => !st(x).off)));
    if (on && !booting && ctx.state === "suspended") AudioCore.wake(); // undo or a patch can switch things back on after everything was off
    if (!booting) draw();
  }
  // everything off: stops the transport, switches every module off and suspends the audio engine (no work at all);
  // on again brings back the ones that were on
  const allBtn = $("[data-pb-allpower]");
  allBtn.addEventListener("click", () => {
    remember();
    const vis = shown();
    if (vis.some((n) => !st(n).off)) {
      layout.wasOff = vis.filter((n) => st(n).off);
      AudioCore.play(false); vis.forEach((n) => power(n, false));
      setTimeout(() => { if (!shown().some((n) => !st(n).off)) ctx.suspend().catch(() => {}); }, 120);
    } else {
      const keep = new Set((layout.wasOff || []).filter((n) => vis.includes(n)));
      if (keep.size >= vis.length) keep.clear();
      AudioCore.wake(); vis.forEach((n) => power(n, !keep.has(n)));
      delete layout.wasOff;
    }
    saveLayout();
  });
  // ---------- racks: a few modules saved together (settings and the cables between them), added again in one go ----------
  const selected = new Set(), rackBtn = $("[data-pb-rack]");
  function select(n, on) { if (on) selected.add(n); else selected.delete(n); wins[n].classList.toggle("is-sel", on); rackBtn.disabled = [...selected].filter((x) => MULTI.has(wins[x].dataset.pbType)).length < 2; }
  function clearSel() { [...selected].forEach((n) => select(n, false)); }
  const RKEY = "patchbay-racks";
  let racks = [];
  try { racks = JSON.parse(localStorage.getItem(RKEY) || "[]"); } catch {}
  const RACKS = {
    "Dub echo": { mods: [{ type: "Filter", controls: { Cutoff: "55", Res: "35" } }, { type: "Tape Loop", controls: { Feedback: "68", Age: "45", Mix: "50" } }], cables: [[0, "", 1, ""]] },
    "Echo stack": { mods: [{ type: "Bounce", controls: { Mix: "40" } }, { type: "Tape Loop", controls: { Mix: "35", Feedback: "35" } }], cables: [[0, "", 1, ""]] },
  };
  rackBtn.addEventListener("click", () => {
    const names = [...selected].filter((n) => wins[n] && !wins[n].hidden && MULTI.has(wins[n].dataset.pbType));
    if (names.length < 2) return;
    const name = (prompt("Rack name", "") || "").trim(); if (!name) return;
    const x0 = Math.min(...names.map((n) => wins[n].offsetLeft)), y0 = Math.min(...names.map((n) => wins[n].offsetTop));
    const els = controlEls(), byLen = names.map((n, i) => i).sort((a, b) => names[b].length - names[a].length), idx = (jack) => { const i = byLen.find((k) => jack === names[k] || jack.startsWith(names[k] + " ")); return i == null ? null : [i, jack.slice(names[i].length)]; };
    const mods = names.map((n) => {
      const controls = {};
      for (const [id, el] of els) if (id.startsWith(n + "|")) controls[id.slice(n.length + 1)] = modBase.has(id) ? String(modBase.get(id)) : el.value;
      return { type: wins[n].dataset.pbType, dx: wins[n].offsetLeft - x0, dy: wins[n].offsetTop - y0, controls, off: !!st(n).off };
    });
    const inner = (list) => list.map(([f, t]) => [idx(f), idx(t)]).filter(([a, b]) => a && b).map(([a, b]) => [a[0], a[1], b[0], b[1]]);
    const r = { name, mods, cables: inner(cables), midi: inner(midi) };
    racks = racks.filter((x) => x.name !== name).concat(r);
    localStorage.setItem(RKEY, JSON.stringify(racks)); fillAdd();
  });
  function addRack(r, at) {
    remember(); clearSel();
    const names = r.mods.map((m) => { const n = freeName(m.type); instantiate(m.type, n); return n; });
    const W = space.clientWidth;
    let cx = 0;
    const offs = names.map((n, i) => { const wd = sizeWin(n, W), m = r.mods[i]; const o = m.dx != null ? [m.dx, m.dy] : [cx, 0]; cx += wd + GAP; return o; });
    const bw = Math.min(W, Math.max(...names.map((n, i) => offs[i][0] + wins[n].offsetWidth))), bh = Math.max(...names.map((n, i) => offs[i][1] + wins[n].offsetHeight));
    const placed = shown().filter((m) => !names.includes(m)).map(rect), p = at && !narrow() ? { x: Math.max(0, Math.min(at.x - 20, W - bw)), y: Math.max(0, at.y - 14) } : narrow() ? { x: 0, y: placed.reduce((m, q) => Math.max(m, q.y + q.h + GAP), 0) } : spot(bw, bh, placed, W);
    names.forEach((n, i) => { put(n, Math.min(p.x + offs[i][0], Math.max(0, W - wins[n].offsetWidth)), p.y + offs[i][1]); wins[n].style.zIndex = ++z; });
    const els = controlEls();
    names.forEach((n, i) => {
      for (const [label, v] of Object.entries(r.mods[i].controls || {})) { const el = els.get(n + "|" + label); if (!el || el.value === v) continue; el.value = v; el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); }
      if (r.mods[i].off) power(n, false);
    });
    const link = (list, into) => (list || []).forEach(([a, sa, b, sb]) => { const f = names[a] + sa, t = names[b] + sb; if (!into.some(([x, y]) => x === f && y === t)) into.push([f, t]); });
    link(r.cables, cables); link(r.midi, midi);
    patchSel.value = "custom"; apply(); fit(); saveLayout(); fillAdd();
    names.forEach((n) => select(n, true));
    wins[names[0]].scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  space.addEventListener("pointerdown", (e) => { if (selected.size && !e.shiftKey && !e.target.closest(".pb__win")) clearSel(); });
  function sizeWin(n, W) {
    const w = wins[n], pref = WIDTH[w.dataset.pbType] || 400;
    w.style.maxWidth = W + "px";
    if (narrow()) { w.style.width = W + "px"; return W; }
    if (pref === "auto") { w.style.width = "max-content"; return w.offsetWidth; }
    const wd = pref === "full" ? W : Math.min(pref, W);
    w.style.width = wd + "px";
    return wd;
  }
  function put(n, x, y) {
    wins[n].style.left = x + "px"; wins[n].style.top = y + "px";
    if (!narrow()) Object.assign(st(n), { x, y });
  }
  // the highest free spot (then the leftmost) where a window of this size fits
  function spot(wd, h, placed, W) {
    const xs = [0, ...placed.map((r) => r.x + r.w + GAP)].filter((x) => x + wd <= W + 0.5), ys = [0, ...placed.map((r) => r.y + r.h + GAP)];
    let best = null;
    for (const y of ys) for (const x of xs) {
      if (best && (y > best.y || (y === best.y && x >= best.x))) continue;
      if (placed.some((r) => x < r.x + r.w + GAP && r.x < x + wd + GAP && y < r.y + r.h + GAP && r.y < y + h + GAP)) continue;
      best = { x, y };
    }
    return best || { x: 0, y: Math.max(0, ...placed.map((r) => r.y + r.h + GAP)) };
  }
  const rect = (n) => ({ x: wins[n].offsetLeft, y: wins[n].offsetTop, w: wins[n].offsetWidth, h: wins[n].offsetHeight });
  const rank = (n) => { const t = wins[n].dataset.pbType, i = ORDER.indexOf(t), m = n.match(/ (\d+)$/); return (i < 0 ? 99 : i) * 100 + (m && n !== t ? +m[1] : 1); };
  function tidy() {
    remember();
    const W = space.clientWidth, placed = [];
    for (const n of shown().sort((a, b) => rank(a) - rank(b))) {
      const wd = sizeWin(n, W), h = wins[n].offsetHeight;
      const p = narrow() ? { x: 0, y: placed.reduce((m, r) => Math.max(m, r.y + r.h + GAP), 0) } : spot(wd, h, placed, W);
      put(n, p.x, p.y); placed.push({ x: p.x, y: p.y, w: wd, h });
    }
    fit(); saveLayout();
  }
  function placeNew(n) {
    const W = space.clientWidth, wd = sizeWin(n, W), h = wins[n].offsetHeight;
    const placed = shown().filter((m) => m !== n).map(rect);
    const p = narrow() ? { x: 0, y: placed.reduce((m, r) => Math.max(m, r.y + r.h + GAP), 0) } : spot(wd, h, placed, W);
    put(n, p.x, p.y); wins[n].style.zIndex = ++z; fit(); saveLayout();
  }
  function restoreLayout() {
    for (const [n, w] of Object.entries(wins)) { const s = layout.wins[n] || {}; w.hidden = !!s.hidden; w.classList.toggle("is-folded", !!s.fold); w.querySelector("[data-pb-fold]").setAttribute("aria-pressed", String(!!s.fold)); power(n, !s.off); }
    const W = space.clientWidth, known = shown().filter((n) => layout.wins[n] && layout.wins[n].x != null);
    if (narrow() || !known.length) return tidy();
    for (const n of known) { sizeWin(n, W); put(n, Math.min(layout.wins[n].x, Math.max(0, W - wins[n].offsetWidth)), layout.wins[n].y); }
    shown().filter((n) => !known.includes(n)).forEach(placeNew);
    fit();
  }
  // ---------- instances ----------
  const freeName = (type) => { if (!wins[type]) return type; let i = 2; while (wins[`${type} ${i}`]) i++; return `${type} ${i}`; };
  function instantiate(type, name) {
    const tpl = document.querySelector(`template[data-pb-tpl="${type}"]`); if (!tpl || wins[name]) return wins[name] || null;
    const box = document.createElement("div"); box.innerHTML = tpl.innerHTML.split("__PBNAME__").join(name);
    const w = box.firstElementChild;
    w.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
    w.querySelectorAll("[aria-labelledby]").forEach((e) => e.removeAttribute("aria-labelledby"));
    space.append(w); setupWindow(name, w);
    const init = AudioCore.types[type];
    if (init) init(WINDOW_INIT.has(type) ? w : w.querySelector(ROOT_SEL), name);
    if (opened) w.querySelectorAll("[data-roomverb]").forEach((r) => r.dispatchEvent(new Event("ac-open")));
    return w;
  }
  function show(n) { remember(); wins[n].hidden = false; st(n).hidden = false; placeNew(n); fillAdd(); }
  function openType(type) {
    remember();
    let n = Object.keys(wins).find((k) => wins[k].dataset.pbType === type && wins[k].hidden);
    if (n) show(n);
    else if (MULTI.has(type)) { n = freeName(type); instantiate(type, n); placeNew(n); fillAdd(); }
    if (n) wins[n].scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function closeWin(n) {
    remember();
    const w = wins[n], mine = new Set([...w.querySelectorAll(".pb__jack")].map(jackName));
    w.hidden = true; st(n).hidden = true;
    cables = cables.filter(([f, t]) => !mine.has(f) && !mine.has(t)); midi = midi.filter(([f, t]) => !mine.has(f) && !mine.has(t));
    modc = modc.filter(([f, id]) => { const el = findCtl(id), gone = mine.has(f) || (el && w.contains(el)); if (gone) restoreBase(id); return !gone; });
    if (menuJack && w.contains(menuJack)) closeMenu();
    patchSel.value = "custom"; apply(); fit(); saveLayout(); fillAdd();
  }
  const addSel = $("[data-pb-add]");
  function fillAdd() {
    const types = ORDER.filter((t) => MULTI.has(t) || Object.values(wins).some((w) => w.dataset.pbType === t && w.hidden));
    const og = (label, opts) => { const g = document.createElement("optgroup"); g.label = label; g.append(...opts); return g; };
    addSel.replaceChildren(new Option("+ Module", ""), og("Modules", types.map((t) => new Option(t, t))), og("Racks", [...Object.keys(RACKS).map((n) => new Option(n, "R:" + n)), ...racks.map((r) => new Option(r.name, "r:" + r.name)), ...(racks.length ? [new Option("Delete a rack…", "rdel")] : [])]));
    addSel.value = "";
    // the palette: the same list as tiles
    const pal = bar.querySelector(".pb__pal") || makePal();
    const tile = (v, label, del) => `<span class="pb__tile"><button type="button" data-add="${v}">${label}</button>${del ? `<button type="button" class="pb__tile-x" data-del="${del}" aria-label="Delete ${del}" title="Delete">\u00d7</button>` : ""}</span>`;
    pal.innerHTML = `<div class="pb__pal-row">${types.map((t) => tile(t, t)).join("")}</div><div class="pb__pal-head">Racks</div><div class="pb__pal-row">${Object.keys(RACKS).map((n) => tile("R:" + n, n)).join("")}${racks.map((r) => tile("r:" + r.name, r.name, r.name)).join("")}</div>`;
  }
  // the palette opens under + Module, or where the workspace was double-clicked; a tile clicked adds the module
  // (at that spot after a double-click), a tile dragged into the workspace puts it where it is dropped
  function makePal() {
    const el = document.createElement("div"), btn = $("[data-pb-pal]");
    el.className = "pb__pal"; el.hidden = true; bar.append(el);
    let at = null;
    const close = () => { el.hidden = true; el.classList.remove("is-float"); btn.setAttribute("aria-pressed", "false"); at = null; };
    el.open = (p, cx, cy) => {
      at = p || null; el.hidden = false; btn.setAttribute("aria-pressed", "true");
      el.classList.toggle("is-float", !!p);
      if (p) { el.style.left = Math.min(cx, innerWidth - el.offsetWidth - 8) + "px"; el.style.top = Math.min(cy, innerHeight - el.offsetHeight - 8) + "px"; }
      else { el.style.left = Math.max(0, Math.min(btn.offsetLeft, bar.clientWidth - el.offsetWidth)) + "px"; el.style.top = ""; }
    };
    btn.addEventListener("click", () => (el.hidden ? el.open() : close()));
    document.addEventListener("pointerdown", (e) => { if (!el.hidden && !e.target.closest(".pb__pal, [data-pb-pal]")) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !el.hidden) close(); });
    const place = (v, p) => {
      if (v.startsWith("R:")) return addRack(RACKS[v.slice(2)], p);
      if (v.startsWith("r:")) { const r = racks.find((x) => x.name === v.slice(2)); return r && addRack(r, p); }
      if (p) openTypeAt(v, p); else openType(v);
    };
    el.addEventListener("click", (e) => {
      const d = e.target.closest("[data-del]"); if (!d) return;
      if (!confirm(`Delete the rack "${d.dataset.del}"?`)) return;
      racks = racks.filter((r) => r.name !== d.dataset.del); localStorage.setItem(RKEY, JSON.stringify(racks)); fillAdd();
    });
    el.addEventListener("pointerdown", (e) => {
      const c = e.target.closest("[data-add]"); if (!c) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, v = c.dataset.add; let ghost = null;
      const move = (ev) => {
        if (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) { ghost = c.cloneNode(true); ghost.className = "pb__ghost"; document.body.append(ghost); el.classList.add("is-dragging"); }
        if (ghost) { ghost.style.left = ev.clientX + 10 + "px"; ghost.style.top = ev.clientY + 10 + "px"; }
      };
      const up = (ev) => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
        el.classList.remove("is-dragging");
        if (ghost) {
          ghost.remove();
          const r = space.getBoundingClientRect();
          if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) place(v, { x: ev.clientX - r.left, y: ev.clientY - r.top });
        } else place(v, at);
        close();
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    });
    space.addEventListener("dblclick", (e) => {
      if (SOLO || e.target.closest(".pb__win, .pb__menu") || learning) return;
      const r = space.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (cableNear(x, y)) return;
      el.open({ x, y }, e.clientX, e.clientY);
    });
    return el;
  }
  function openTypeAt(type, p) {
    remember();
    let n = Object.keys(wins).find((k) => wins[k].dataset.pbType === type && wins[k].hidden);
    if (n) { wins[n].hidden = false; st(n).hidden = false; }
    else if (MULTI.has(type)) { n = freeName(type); instantiate(type, n); }
    if (!n) return;
    const W = space.clientWidth, wd = sizeWin(n, W);
    if (narrow()) placeNew(n);
    else { put(n, Math.max(0, Math.min(p.x - 20, W - wd)), Math.max(0, p.y - 14)); wins[n].style.zIndex = ++z; fit(); saveLayout(); }
    fillAdd();
  }
  addSel.addEventListener("change", () => {
    const t = addSel.value; addSel.value = "";
    if (t.startsWith("R:")) return addRack(RACKS[t.slice(2)]);
    if (t.startsWith("r:")) { const r = racks.find((x) => x.name === t.slice(2)); return r && addRack(r); }
    if (t === "rdel") {
      const n = (prompt("Delete which rack? " + racks.map((r) => r.name).join(", "), "") || "").trim();
      if (n && racks.some((r) => r.name === n)) { racks = racks.filter((r) => r.name !== n); localStorage.setItem(RKEY, JSON.stringify(racks)); fillAdd(); }
      return;
    }
    if (t) openType(t);
  });
  $("[data-pb-tidy]").addEventListener("click", tidy);

  // ---------- cables ----------
  const COLORS = ["#ffb070", "#8fd3ff", "#b8f07a", "#ff8fb8", "#ffe27a", "#9ff0e0"];
  const MIDI_COLOR = "#c792ff";
  let cables = [], midi = [], modc = [], temp = null, hot = null, menuJack = null;
  const MOD_COLOR = "#5fe0c0";
  const ATTR = { audio: ["data-pb-out", "data-pb-in"], midi: ["data-pb-mout", "data-pb-min"] };
  const jackEl = (attr, n) => space.querySelector(`[${attr}="${CSS.escape(n)}"]`);
  const jackPos = (el) => {
    if (!el || el.closest(".pb__win[hidden]")) return null;
    const r = el.getBoundingClientRect(), rr = space.getBoundingClientRect();
    return [r.left - rr.left + r.width / 2, r.top - rr.top + r.height / 2];
  };
  const ptr = (e) => { const r = space.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  // cables leave outputs to the right and enter inputs from the left, sagging a little; the bends stay inside the workspace
  const curve = ([x1, y1], [x2, y2]) => { const W = space.clientWidth, dx = Math.min(160, Math.max(50, Math.abs(x2 - x1) * 0.45)), sag = 40 + Math.abs(x2 - x1) * 0.06, c1 = Math.min(W - 4, x1 + dx), c2 = Math.max(4, x2 - dx); return `M ${x1} ${y1} C ${c1} ${y1 + sag}, ${c2} ${y2 + sag}, ${x2} ${y2}`; };
  function draw(full = true) {
    if (SOLO) return;
    const W = space.clientWidth, H = space.clientHeight;
    under.setAttribute("viewBox", `0 0 ${W} ${H}`); over.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const lo = [], hi = [];
    const hotJacks = hot && wins[hot] ? new Set([...wins[hot].querySelectorAll(".pb__jack")].map(jackName)) : null, menuName = menuJack ? jackName(menuJack) : null;
    const sig = routeSig();
    // routes are searched once the layout has held still for a moment
    if (sig !== routedFor && sig !== routePending) { routePending = sig; clearTimeout(routeT); routeT = setTimeout(() => { computeRoutes(); routedFor = sig; routeVer++; if (prefs.cables === "rope") wake(); else draw(); }, 140); }
    if (prefs.cables === "rope") { syncRopes(); if (full) wake(); }
    const add = (from, to, kind, color) => {
      const key = `${kind}|${from}|${to}`;
      let d;
      if (prefs.cables === "grid") {
        const a = jackPos(jackEl(ATTR[kind][0], from)), b = jackPos(jackEl(ATTR[kind][1], to)); if (!a || !b) return;
        const rt = sig === routedFor && routes[key];
        d = rt ? roundedPath(rt) : curve(a, b);
      } else {
        const rope = ropes.get(key); if (!rope || !rope.on) return;
        d = smooth(rope.p);
      }
      const lit = (hotJacks && (hotJacks.has(from) || hotJacks.has(to))) || from === menuName || to === menuName;
      if (prefs.show === "hover" && !lit) return;
      const off = AudioCore.isBypassed(from) || AudioCore.isBypassed(to), cs = kind === "audio" ? clipState(from) : "";
      const tip = kind === "audio" && clipSt[from] && prefs.clips !== "off" ? `: peak ${dbfs(clipSt[from].hold)}${cs ? `, ${cs} clipping` : ""}` : "";
      (lit ? hi : lo).push(`<path class="pb__cable${kind === "midi" ? " pb__cable--midi" : ""}${lit ? " is-lit" : ""}${off ? " is-off" : ""}${cs ? " is-" + cs : ""}"${kind === "audio" ? ` data-f="${from}" data-t="${to}"` : ""} d="${d}" stroke="${cs === "hard" ? "#ff3b30" : cs === "soft" ? "#ffb020" : color}"><title>${kind === "midi" ? "MIDI: " : ""}${from} to ${to}${tip}</title></path>`);
      if (prefs.flow === "on" && !off) (lit ? hi : lo).push(`<path class="pb__flow${kind === "midi" ? " pb__flow--midi" : ""}" data-f="${from}" d="${d}" style="stroke-dashoffset:${(-(flowOff[from] || 0)).toFixed(1)}px;opacity:${flowOp(kind, from).toFixed(2)}"/>`);
    };
    cables.forEach(([f, t], i) => add(f, t, "audio", COLORS[i % COLORS.length]));
    midi.forEach(([f, t]) => add(f, t, "midi", MIDI_COLOR));
    // modulation cables: from a mod jack to the knob it moves
    for (const [f, id] of modc) {
      const a = jackPos(space.querySelector(`[data-pb-modout="${CSS.escape(f)}"]`)), b = modPoint(id); if (!a || !b) continue;
      hi.push(`<path class="pb__cable pb__cable--mod${AudioCore.isBypassed(f) ? " is-off" : ""}" d="${curve(a, b)}" stroke="${MOD_COLOR}"><title>${f} to ${id.replace("|", " ")}</title></path><circle class="pb__moddot" cx="${b[0].toFixed(1)}" cy="${b[1].toFixed(1)}" r="4" fill="${MOD_COLOR}"/>`);
    }
    if (temp) hi.push(`<path class="pb__cable pb__cable--temp is-lit" d="${curve(temp.a, temp.b)}" stroke="${temp.kind === "midi" ? MIDI_COLOR : temp.kind === "mod" ? MOD_COLOR : "#efe6cd"}"/>`);
    under.innerHTML = ""; over.innerHTML = lo.join("") + hi.join("");
    drawMap();
    if (!full) return;
    const used = new Set([...cables, ...midi, ...modc].flatMap(([f, t]) => [`o:${f}`, `i:${t}`]));
    space.querySelectorAll(".is-modded").forEach((el) => el.classList.remove("is-modded"));
    for (const [, id] of modc) { const el = findCtl(id); if (el) el.classList.add("is-modded"); }
    space.querySelectorAll(".pb__jack").forEach((j) => j.classList.toggle("is-used", used.has(`${isOutJack(j) ? "o" : "i"}:${jackName(j)}`)));
    const live = AudioCore.modules();
    space.querySelectorAll("[data-pb-live]").forEach((d) => d.classList.toggle("is-on", d.dataset.pbLive === "Output" || live.includes(d.dataset.pbLive)));
  }
  // ---------- cable routing ----------
  // Each cable leaves its jack upward to just above its window, then takes the cheapest path on a 7 px grid
  // to just above the other window: windows are walls, turns cost a little, and lanes other cables already
  // use cost a little too, so cables spread out instead of piling up. Corners are rounded.
  const CELL = 7, PAD = 4;
  let routes = {}, routedFor = "", routePending = "", routeVer = 0, routeT = 0, buf = null;
  const routeSig = () => {
    const r = shown().map((n) => { const w = wins[n]; return `${w.offsetLeft},${w.offsetTop},${w.offsetWidth},${w.offsetHeight}`; }).join(";");
    const ends = [...cables.map((c) => ["audio", ...c]), ...midi.map((c) => ["midi", ...c])].map(([k, f, t]) => { const a = jackPos(jackEl(ATTR[k][0], f)), b = jackPos(jackEl(ATTR[k][1], t)); return `${k}${f}>${t}@${a && a.map(Math.round)}/${b && b.map(Math.round)}`; }).join(";");
    return `${space.clientWidth}x${space.clientHeight}|${r}|${ends}`;
  };
  function computeRoutes() {
    const W = space.clientWidth, H = space.clientHeight, ox = -PAD * CELL, oy = -PAD * CELL;
    const cols = Math.ceil(W / CELL) + 2 * PAD, rows = Math.ceil(H / CELL) + 2 * PAD, N = cols * rows;
    const wall = new Uint8Array(N), used = new Uint8Array(N);
    for (const n of shown()) {
      const w = wins[n], x0 = w.offsetLeft, y0 = w.offsetTop, x1 = x0 + w.offsetWidth, y1 = y0 + w.offsetHeight;
      for (let r = Math.max(0, Math.floor((y0 - oy) / CELL)); r < Math.min(rows, Math.ceil((y1 - oy) / CELL)); r++) {
        const cy = oy + (r + 0.5) * CELL; if (cy < y0 - 1 || cy > y1 + 1) continue;
        for (let c = Math.max(0, Math.floor((x0 - ox) / CELL)); c < Math.min(cols, Math.ceil((x1 - ox) / CELL)); c++) { const cx = ox + (c + 0.5) * CELL; if (cx >= x0 - 1 && cx <= x1 + 1) wall[r * cols + c] = 1; }
      }
    }
    if (!buf || buf.n < N * 4) buf = { n: N * 4, g: new Float32Array(N * 4), prev: new Int32Array(N * 4), heapF: new Float32Array(N * 4), heapS: new Int32Array(N * 4) };
    const cellOf = (x, y) => [Math.max(0, Math.min(cols - 1, Math.floor((x - ox) / CELL))), Math.max(0, Math.min(rows - 1, Math.floor((y - oy) / CELL)))];
    const center = (i) => [ox + ((i % cols) + 0.5) * CELL, oy + (Math.floor(i / cols) + 0.5) * CELL];
    const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    function search(s, g) {
      const { g: G, prev, heapF, heapS } = buf, si = s[1] * cols + s[0], gi = g[1] * cols + g[0];
      G.fill(Infinity, 0, N * 4); let hn = 0;
      const push = (f, st) => { let i = hn++; while (i > 0) { const pi = (i - 1) >> 1; if (heapF[pi] <= f) break; heapF[i] = heapF[pi]; heapS[i] = heapS[pi]; i = pi; } heapF[i] = f; heapS[i] = st; };
      const pop = () => { const top = heapS[0], f = heapF[--hn], st = heapS[hn]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && heapF[c + 1] < heapF[c]) c++; if (heapF[c] >= f) break; heapF[i] = heapF[c]; heapS[i] = heapS[c]; i = c; } heapF[i] = f; heapS[i] = st; return top; };
      const hx = g[0], hy = g[1], h = (i) => Math.abs((i % cols) - hx) + Math.abs(Math.floor(i / cols) - hy);
      G[si * 4] = 0; prev[si * 4] = -1; push(h(si), si * 4);
      let guard = 0;
      while (hn && guard++ < 400000) {
        const st = pop(), i = st >> 2, d = st & 3, gc = G[st];
        if (i === gi) { const out = []; for (let k = st; k >= 0; k = prev[k]) out.push(k >> 2); return out.reverse(); }
        const x = i % cols, y = (i - x) / cols;
        for (let nd = 0; nd < 4; nd++) {
          if (nd === (d + 2) % 4) continue;
          const nx = x + DX[nd], ny = y + DY[nd]; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const ni = ny * cols + nx; if (wall[ni] && ni !== gi) continue;
          const ns = ni * 4 + nd, cost = gc + 1 + (nd !== d ? 4 : 0) + used[ni] * 2;
          if (cost < G[ns]) { G[ns] = cost; prev[ns] = st; push(cost + h(ni), ns); }
        }
      }
      return null;
    }
    const out = {};
    for (const [kind, from, to] of [...cables.map((c) => ["audio", ...c]), ...midi.map((c) => ["midi", ...c])]) {
      const ja = jackEl(ATTR[kind][0], from), jb = jackEl(ATTR[kind][1], to), a = jackPos(ja), b = jackPos(jb);
      if (!a || !b) continue;
      const wa = ja.closest("[data-pb-win]"), wb = jb.closest("[data-pb-win]");
      const sa = [a[0], wa.offsetTop - GAP / 2], sb = [b[0], wb.offsetTop - GAP / 2];
      const cells = search(cellOf(...sa), cellOf(...sb));
      if (!cells) continue;
      cells.forEach((i) => { if (used[i] < 250) used[i] += 1; });
      // corners only, then the first and last runs moved onto the jacks' own lines
      const c = [];
      for (let k = 0; k < cells.length; k++) {
        if (k === 0 || k === cells.length - 1) { c.push(center(cells[k])); continue; }
        const [x0, y0] = center(cells[k - 1]), [x1, y1] = center(cells[k]), [x2, y2] = center(cells[k + 1]);
        if ((x0 === x1) !== (x1 === x2) || (y0 === y1) !== (y1 === y2)) c.push([x1, y1]);
      }
      if (c.length === 1) c.push(c[0].slice());
      const vert = (p, q) => Math.abs(p[0] - q[0]) < 0.5;
      if (vert(c[0], c[1])) c[1][0] = sa[0]; else c[1][1] = sa[1];
      c[0] = sa.slice();
      const L = c.length - 1;
      if (L >= 2) { if (vert(c[L], c[L - 1])) c[L - 1][0] = sb[0]; else c[L - 1][1] = sb[1]; }
      c[L] = sb.slice();
      if (L === 1 && !vert(c[0], c[1]) && Math.abs(c[0][1] - c[1][1]) > 0.5) c.splice(1, 0, [c[0][0], c[1][1]]);
      out[`${kind}|${from}|${to}`] = [a, ...c, b];
    }
    routes = out;
  }
  // ---------- ropes ----------
  const ropes = new Map(), M = 8; // M: how far a rope keeps off a window's edge
  const polyLen = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
  const resample = (pts, n) => {
    const L = polyLen(pts), out = []; let seg = 1, acc = 0;
    for (let k = 0; k < n; k++) {
      const want = (L * k) / (n - 1);
      while (seg < pts.length - 1 && acc + Math.hypot(pts[seg][0] - pts[seg - 1][0], pts[seg][1] - pts[seg - 1][1]) < want) { acc += Math.hypot(pts[seg][0] - pts[seg - 1][0], pts[seg][1] - pts[seg - 1][1]); seg++; }
      const [x0, y0] = pts[seg - 1], [x1, y1] = pts[seg], l = Math.hypot(x1 - x0, y1 - y0) || 1, t = Math.max(0, Math.min(1, (want - acc) / l));
      out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
    return out;
  };
  const roundedPath = (pts) => {
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
      const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy), r = Math.min(9, l1 / 2, l2 / 2);
      if (!l1 || !l2) continue;
      d += ` L ${(cx - ((cx - px) / l1) * r).toFixed(1)} ${(cy - ((cy - py) / l1) * r).toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${(cx + ((nx - cx) / l2) * r).toFixed(1)} ${(cy + ((ny - cy) / l2) * r).toFixed(1)}`;
    }
    const e = pts[pts.length - 1];
    return d + ` L ${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
  };
  const slackK = () => 1.02 + (prefs.slack / 100) * 0.25;
  const smooth = (pts) => {
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) d += ` Q ${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${((pts[i][0] + pts[i + 1][0]) / 2).toFixed(1)} ${((pts[i][1] + pts[i + 1][1]) / 2).toFixed(1)}`;
    const e = pts[pts.length - 1];
    return d + ` L ${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
  };
  // the four fixed points of a rope: each jack, and just above its window where the cable comes out
  function pins(kind, from, to) {
    const ja = jackEl(ATTR[kind][0], from), jb = jackEl(ATTR[kind][1], to), a = jackPos(ja), b = jackPos(jb);
    if (!a || !b) return null;
    const wa = ja.closest("[data-pb-win]"), wb = jb.closest("[data-pb-win]");
    return [a, [a[0], wa.offsetTop - GAP / 2], [b[0], wb.offsetTop - GAP / 2], b];
  }
  function syncRopes() {
    const keep = new Set();
    for (const [kind, list] of [["audio", cables], ["midi", midi]]) for (const [from, to] of list) {
      const key = `${kind}|${from}|${to}`, pn = pins(kind, from, to); keep.add(key);
      let r = ropes.get(key);
      if (!pn) { if (r) r.on = false; continue; }
      if (!r) {
        // a new rope lies along the routed path (or the plain curve until the route is ready), with some slack
        const base = (routes[key] && routes[key].length > 1 ? routes[key] : [pn[0], pn[1], pn[2], pn[3]]);
        const len = polyLen(base), n = Math.max(8, Math.min(90, Math.round(len / 16)));
        const pts = resample(base, n);
        r = { kind, from, to, p: pts, o: pts.map((q) => q.slice()), rest: len * slackK(), n, seeded: !!routes[key] };
        ropes.set(key, r);
      }
      // made before its route was ready: take the route's shape once, as soon as it is
      if (!r.seeded && routes[key] && routes[key].length > 1) { const len = polyLen(routes[key]); r.p = resample(routes[key], Math.max(8, Math.min(90, Math.round(len / 16)))); r.o = r.p.map((q) => q.slice()); r.rest = len * slackK(); r.seeded = true; }
      r.on = true; r.pins = pn;
    }
    for (const k of [...ropes.keys()]) if (!keep.has(k)) ropes.delete(k);
  }
  let simOn = false, quiet = 0;
  function wake() { if (prefs.cables !== "rope") return; quiet = 0; if (!simOn) { simOn = true; requestAnimationFrame(tick); } }
  function tick() {
    if (!simOn) return;
    const moved = stepRopes();
    draw(false);
    quiet = moved < 0.15 ? quiet + 1 : 0;
    if (quiet > 45) { simOn = false; return; }
    requestAnimationFrame(tick);
  }
  function stepRopes() {
    const W = space.clientWidth, H = space.clientHeight;
    const boxes = shown().map((n) => { const w = wins[n]; return [w.offsetLeft - M, w.offsetTop - M, w.offsetLeft + w.offsetWidth + M, w.offsetTop + w.offsetHeight + M]; });
    let moved = 0;
    for (const r of ropes.values()) {
      if (!r.on) continue;
      const pn = r.pins, P = r.p, O = r.o, n = P.length;
      // length: what the routed path needs, never shorter than the straight way between the exits
      const want = Math.max((routes[`${r.kind}|${r.from}|${r.to}`] ? polyLen(routes[`${r.kind}|${r.from}|${r.to}`]) : r.rest) * slackK(), polyLen(pn) * 1.03);
      r.rest += (want - r.rest) * 0.06;
      // too few or too many points for its length: resample along its current shape (no jump)
      const ideal = Math.max(8, Math.min(90, Math.round(r.rest / 16)));
      if (ideal > n * 1.5 || ideal < n * 0.6) { r.p = resample(P, ideal); r.o = r.p.map((q) => q.slice()); continue; }
      const route = routes[`${r.kind}|${r.from}|${r.to}`];
      if (!route || route.length < 2) r.g = null;
      else if (r.gv !== routeVer || !r.g || r.g.length !== n) { r.g = resample(route, n); r.gv = routeVer; }
      P[0] = pn[0].slice(); P[1] = pn[1].slice(); P[n - 2] = pn[2].slice(); P[n - 1] = pn[3].slice();
      for (const k of [0, 1, n - 2, n - 1]) O[k] = P[k].slice();
      for (let i = 2; i < n - 2; i++) {
        const vx = (P[i][0] - O[i][0]) * 0.86, vy = (P[i][1] - O[i][1]) * 0.86;
        O[i][0] = P[i][0]; O[i][1] = P[i][1];
        P[i][0] += vx; P[i][1] += vy + 0.02 + (prefs.slack / 100) * 0.1;
        // lean toward the route through the gaps: loose enough to look like a cable, firm enough to stay off the modules
        if (r.g && r.g[i]) { P[i][0] += (r.g[i][0] - P[i][0]) * 0.035; P[i][1] += (r.g[i][1] - P[i][1]) * 0.035; }
      }
      const seg = r.rest / (n - 1);
      for (let it = 0; it < 10; it++) {
        // keep the links from stretching (slack is allowed)
        for (let i = 1; i < n - 2; i++) {
          const a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1e-6;
          if (d <= seg) continue;
          const f = (d - seg) / d, fa = i <= 1 ? 0 : i + 1 >= n - 2 ? 1 : 0.5, fb = 1 - fa;
          a[0] += dx * f * fa; a[1] += dy * f * fa; b[0] -= dx * f * fb; b[1] -= dy * f * fb;
        }
        // a little stiffness, so it bends like a cable rather than folding
        for (let i = 2; i < n - 2; i++) { const m0 = (P[i - 1][0] + P[i + 1][0]) / 2, m1 = (P[i - 1][1] + P[i + 1][1]) / 2; P[i][0] += (m0 - P[i][0]) * 0.12; P[i][1] += (m1 - P[i][1]) * 0.12; }
        // windows push it out of the way, to their nearest edge
        for (let i = 2; i < n - 2; i++) {
          const q = P[i];
          for (const [x0, y0, x1, y1] of boxes) {
            if (q[0] <= x0 || q[0] >= x1 || q[1] <= y0 || q[1] >= y1) continue;
            const l = q[0] - x0, rr = x1 - q[0], t = q[1] - y0, bt = y1 - q[1], m = Math.min(l, rr, t, bt);
            if (m === l) q[0] = x0; else if (m === rr) q[0] = x1; else if (m === t) q[1] = y0; else q[1] = y1;
          }
          q[0] = Math.max(-PAD * CELL + 3, Math.min(W + PAD * CELL - 3, q[0])); q[1] = Math.max(-PAD * CELL + 3, Math.min(H + PAD * CELL, q[1]));
        }
      }
      for (let i = 2; i < n - 2; i++) moved = Math.max(moved, Math.abs(P[i][0] - O[i][0]) + Math.abs(P[i][1] - O[i][1]));
    }
    return moved;
  }
  function apply() {
    AudioCore.setCables(cables, midi); draw();
    localStorage.setItem(CKEY, JSON.stringify({ sel: patchSel.value, cables, midi, modc }));
  }
  const connect = (kind, from, to) => {
    const list = kind === "midi" ? midi : cables;
    if (!from || !to || from === to || list.some(([f, t]) => f === from && t === to)) return;
    remember(); list.push([from, to]); patchSel.value = "custom";
  };
  // a click on a jack opens its list; a drag draws a cable (out of an input: moves or unplugs the cable in it)
  space.addEventListener("pointerdown", (e) => {
    const j = e.target.closest(".pb__jack"); if (!j) return;
    e.preventDefault(); e.stopPropagation(); AudioCore.wake(); openInstruments();
    const sx = e.clientX, sy = e.clientY;
    const end = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
    const mv = (ev) => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; end(); closeMenu(); dragFrom(j, ev); };
    const up = () => { end(); if (menuJack === j) closeMenu(); else openMenu(j); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  });
  function dragFrom(j, e) {
    if (isModJack(j)) return startModCable(j, e);
    const kind = kindOf(j), name = jackName(j);
    if (isOutJack(j)) return startCable(kind, name, null, e);
    const list = kind === "midi" ? midi : cables, i = list.map((c) => c[1]).lastIndexOf(name);
    if (i >= 0) { remember(); const from = list.splice(i, 1)[0][0]; patchSel.value = "custom"; apply(); return startCable(kind, from, null, e); }
    startCable(kind, null, name, e);
  }
  function startCable(kind, from, to, e) {
    const fwd = from != null, fixed = jackPos(jackEl(ATTR[kind][fwd ? 0 : 1], fwd ? from : to));
    if (!fixed) return;
    temp = { kind, a: fwd ? fixed : ptr(e), b: fwd ? ptr(e) : fixed };
    const seek = ATTR[kind][fwd ? 1 : 0];
    space.dataset.seek = seek; draw();
    // near the top or bottom of the window the page scrolls, so a cable can reach a jack that is off screen
    let last = e, raf = 0;
    const follow = () => { const p = ptr(last); if (fwd) temp.b = p; else temp.a = p; draw(); };
    const tick = () => {
      const y = last.clientY, edge = 70, v = y < edge ? -(edge - y) / 3 : y > innerHeight - edge ? (y - (innerHeight - edge)) / 3 : 0;
      if (v) { window.scrollBy(0, v); follow(); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev) => { last = ev; follow(); };
    const up = (ev) => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const tgt = document.elementFromPoint(ev.clientX, ev.clientY), jack = tgt && tgt.closest(`[${seek}]`);
      temp = null; delete space.dataset.seek;
      if (jack) connect(kind, fwd ? from : jack.getAttribute(seek), fwd ? jack.getAttribute(seek) : to);
      apply();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  // the jack list: everything this jack can connect to, ticked where a cable already runs
  const menu = document.createElement("div"); menu.className = "pb__menu"; menu.hidden = true; space.append(menu);
  function openMenu(j) { menuJack = j; renderMenu(); }
  function closeMenu() { if (!menuJack) return; menu.hidden = true; menuJack = null; draw(); }
  function placeMenu(j) {
    menu.hidden = false;
    const r = j.getBoundingClientRect(), s = space.getBoundingClientRect(), mw = menu.offsetWidth;
    menu.style.left = Math.max(0, Math.min(r.left - s.left + r.width / 2 - mw / 2, s.width - mw)) + "px";
    menu.style.top = r.bottom - s.top + 6 + "px";
    draw();
  }
  // a mod jack's list: the knobs it moves (untick to free one) and Pick a knob
  function renderModMenu(j) {
    const me = jackName(j), mine = modc.filter(([f]) => f === me);
    menu.innerHTML = `<p class="pb__menu-h">${me} mod out \u2192</p>` + mine.map(([, id]) => `<button type="button" class="pb__menu-i" data-mod-id="${id}" aria-pressed="true">${id.replace("|", " \u00b7 ")}</button>`).join("") + `<button type="button" class="pb__menu-i pb__menu-add" data-mod-pick>Pick a knob\u2026</button>`;
    placeMenu(j);
  }
  function renderMenu() {
    if (isModJack(menuJack)) return renderModMenu(menuJack);
    const j = menuJack, out = isOutJack(j), kind = kindOf(j), me = jackName(j), attr = ATTR[kind][out ? 1 : 0];
    const names = [...new Set([...space.querySelectorAll(`[${attr}]`)].filter((e) => !e.closest(".pb__win[hidden]")).map((e) => e.getAttribute(attr)))].filter((n) => n !== me);
    const list = kind === "midi" ? midi : cables, has = (n) => list.some(([f, t]) => (out ? f === me && t === n : f === n && t === me));
    menu.innerHTML = `<p class="pb__menu-h">${me} ${kind === "midi" ? "MIDI " : ""}${out ? "out \u2192" : "in \u2190"}</p>` +
      (names.length ? names.map((n) => `<button type="button" class="pb__menu-i" data-n="${n}" aria-pressed="${has(n)}">${n}</button>`).join("") : `<p class="pb__menu-h">\u2014</p>`);
    menu.hidden = false;
    const r = j.getBoundingClientRect(), s = space.getBoundingClientRect(), mw = menu.offsetWidth;
    menu.style.left = Math.max(0, Math.min(r.left - s.left + r.width / 2 - mw / 2, s.width - mw)) + "px";
    menu.style.top = r.bottom - s.top + 6 + "px";
    draw();
  }
  menu.addEventListener("click", (e) => {
    if (menuJack && isModJack(menuJack)) {
      const me = jackName(menuJack), rm = e.target.closest("[data-mod-id]");
      if (rm) { unmod(me, rm.dataset.modId); renderModMenu(menuJack); }
      else if (e.target.closest("[data-mod-pick]")) { closeMenu(); startPick(me); }
      return;
    }
    const b = e.target.closest("[data-n]"); if (!b || !menuJack) return;
    const out = isOutJack(menuJack), kind = kindOf(menuJack), me = jackName(menuJack), n = b.dataset.n, list = kind === "midi" ? midi : cables;
    const [from, to] = out ? [me, n] : [n, me], i = list.findIndex(([f, t]) => f === from && t === to);
    if (i >= 0) { remember(); list.splice(i, 1); patchSel.value = "custom"; } else connect(kind, from, to);
    apply(); renderMenu();
  });
  document.addEventListener("pointerdown", (e) => { if (menuJack && !e.target.closest(".pb__menu, .pb__jack")) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
  // a Multitrack track was removed: its cables go, the ones after it move up a number
  document.addEventListener("pb-rename", (e) => {
    const map = e.detail, mv = (n) => (n in map ? map[n] : n);
    cables = cables.map(([f, t]) => [mv(f), mv(t)]).filter(([f, t]) => f && t);
    patchSel.value = "custom"; apply();
  });
  document.addEventListener("pb-redraw", () => draw());
  let opened = false;
  function openInstruments() {
    if (opened) return; opened = true;
    document.querySelectorAll("[data-roomverb]").forEach((r) => r.dispatchEvent(new Event("ac-open")));
  }
  document.addEventListener("pointerdown", () => { AudioCore.wake(); openInstruments(); }, { once: true });
  AudioCore.onChange(draw);
  window.addEventListener("resize", () => { if (narrow()) tidy(); else fit(); });

  // ---------- patches ----------
  const BUILT = {
    "Sequenced Resynth": { cables: [["Master", "Output"], ["Multitrack", "Master"], ["Resynth", "Roomverb"], ["Roomverb", "Master"], ["Wind Generator", "Master"], ["AV Color", "Master"]], midi: [["Sequencer", "Resynth"]] },
    "AV Color plays Resynth": { cables: [["Master", "Output"], ["Multitrack", "Master"], ["Resynth", "Delay"], ["Delay", "Roomverb"], ["Roomverb", "Master"]], midi: [["AV Color", "Resynth"]], knobs: { Delay: { "delay-time": 55, "delay-fb": 35, "delay-mix": 30 } } },
    "Sequencer jumps AV Color": { cables: [["Master", "Output"], ["Multitrack", "Master"], ["AV Color", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Master"]], midi: [["Sequencer", "AV Color"], ["Sequencer", "Resynth"]] },
    "Storm outside": { cables: [["Master", "Output"], ["Multitrack", "Master"], ["Wind Generator", "Filter"], ["Filter", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Master"]], midi: [["Sequencer", "Resynth"]], knobs: { Filter: { "filter-cut": 45, "filter-res": 30 } } },
    "Straight out": { cables: [["Master", "Output"], ["Multitrack", "Master"], ["Resynth", "Master"], ["Wind Generator", "Master"], ["Roomverb", "Master"], ["AV Color", "Master"]], midi: [] },
    Wobble: { cables: [["Master", "Output"], ["Multitrack", "Master"], ["Resynth", "Filter"], ["Filter", "Roomverb"], ["Roomverb", "Master"]], midi: [["Sequencer", "Resynth"]], modc: [["LFO", "Filter|Cutoff"]], knobs: { Filter: { "filter-cut": 45, "filter-res": 55 } } },
    "Tape echoes": { cables: [["Master", "Output"], ["Multitrack", "Master"], ["Resynth", "Tape Loop"], ["Tape Loop", "Roomverb"], ["Roomverb", "Master"]], midi: [["Sequencer", "Resynth"]], knobs: { "Tape Loop": { "tl-mix": 45 } } },
    "Bouncing balls": { cables: [["Master", "Output"], ["Multitrack", "Master"], ["Resynth", "Bounce"], ["Bounce", "Roomverb"], ["Roomverb", "Master"]], midi: [["AV Color", "Resynth"]], knobs: { Bounce: { "bn-drop": 62, "bn-mix": 45 } } },
    "Record everything": { cables: [["Master", "Output"], ["Multitrack", "Master"], ["Resynth", "Delay"], ["Delay", "Roomverb"], ["Wind Generator", "Roomverb"], ["AV Color", "Roomverb"], ["Roomverb", "Master"], ["Roomverb", "Multitrack"]], midi: [["Sequencer", "Resynth"]] },
  };
  // an embedded patcher starts from its page's own patch, and offers that instead of the Lab's
  const FIRST = (() => { if (!bar.dataset.pbDefault) return "Sequenced Resynth"; let d = null; try { d = JSON.parse(bar.dataset.pbDefault); } catch {} if (!d) return "Sequenced Resynth"; for (const k of Object.keys(BUILT)) delete BUILT[k]; BUILT[d.name || "Default"] = d; return d.name || "Default"; })();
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
  const rename = (n) => (n === "Recorder" ? "Multitrack" : n); // patches saved before the Recorder became the Multitrack
  const winOf = (n) => { const j = space.querySelector(`[data-pb-modout="${CSS.escape(n)}"], [data-pb-out="${CSS.escape(n)}"], [data-pb-in="${CSS.escape(n)}"], [data-pb-mout="${CSS.escape(n)}"], [data-pb-min="${CSS.escape(n)}"]`); return j && j.closest("[data-pb-win]"); };
  // a patch can bring back closed windows and make the extra instances it uses
  function ensure(n) {
    const w = winOf(n);
    if (w) { if (w.hidden) show(w.dataset.pbWin); return true; }
    if (MULTI.has(n)) { instantiate(n, n); placeNew(n); fillAdd(); return true; }
    const m = n.match(/^(.+?) (\d+)$/);
    if (m && MULTI.has(m[1])) { instantiate(m[1], n); placeNew(n); fillAdd(); return true; }
    return false;
  }
  function setVal(inst, k, v) {
    if (k === "ftype") { const f = filters[inst]; if (f) f.set(v); }
    else if (knobs[inst] && knobs[inst][k]) knobs[inst][k].set(v);
  }
  function load(p, reveal = true) {
    const fix = (list) => (list || []).map(([f, t]) => [rename(f), rename(t)]).filter(([f, t]) => (reveal ? ensure(f) && ensure(t) : (winOf(f) && !winOf(f).hidden) && (winOf(t) && !winOf(t).hidden)));
    cables = fix(p.cables); midi = fix(p.midi);
    modc.forEach(([, id]) => restoreBase(id));
    modc = (p.modc || []).filter(([f]) => (reveal ? ensure(f) : winOf(f) && !winOf(f).hidden));
    for (const [k, v] of Object.entries(p.knobs || {})) {
      if (v && typeof v === "object") for (const [kk, vv] of Object.entries(v)) setVal(k, kk, vv);
      else setVal(k.startsWith("delay") ? "Delay" : k.startsWith("filter") ? "Filter" : "Output", k, v);
    }
    if (p.ftype) setVal("Filter", "ftype", p.ftype);
    apply();
  }
  patchSel.addEventListener("change", () => {
    const v = patchSel.value, cur = patchSel.dataset.current;
    if (v.startsWith("b:") || v.startsWith("u:")) remember();
    if (v.startsWith("b:")) { fill(v); load(BUILT[v.slice(2)]); return; }
    if (v.startsWith("u:")) { const p = mine.find((x) => x.name === v.slice(2)); fill(v); if (p && p.v === 2) loadSession(p.name); else if (p) load(p); return; }
    if (v === "custom") return;
    patchSel.value = cur;
    if (v === "save") {
      const name = (prompt("Patch name", cur && cur.startsWith("u:") ? cur.slice(2) : "") || "").trim();
      if (!name) return;
      const p = { name, v: 2 };
      const at = mine.findIndex((x) => x.name === name);
      if (at >= 0) mine[at] = p; else mine.push(p);
      localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("u:" + name);
      saveSession(name);
    } else if (v === "delete" && cur.startsWith("u:")) {
      if (!confirm(`Delete the patch "${cur.slice(2)}"?`)) return;
      sDel(cur.slice(2));
      mine = mine.filter((x) => x.name !== cur.slice(2)); localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("b:" + FIRST);
    }
  });

  // ---------- loudness: short-term LUFS, K-weighted, over the last 3 seconds ----------
  const kPre = ctx.createBiquadFilter(), kHp = ctx.createBiquadFilter(), kSplit = ctx.createChannelSplitter(2), kAn = [ctx.createAnalyser(), ctx.createAnalyser()], kBuf = new Float32Array(2048), kHist = [];
  kPre.type = "highshelf"; kPre.frequency.value = 1681; kPre.gain.value = 4; kHp.type = "highpass"; kHp.frequency.value = 38; kHp.Q.value = 0.5;
  kAn.forEach((a, i) => { a.fftSize = 2048; kSplit.connect(a, i); });
  AudioCore.post().connect(kPre).connect(kHp).connect(kSplit);
  const lufsEl = $("[data-pb-lufs]");
  let lufsAt = 0;
  // ---------- output meter: stereo LEDs, green, yellow, red at the top ----------
  const mc = $("[data-pb-meter]"), mg = mc.getContext("2d"), td = new Float32Array(1024), lvs = [0, 0];
  (function meter(now) {
    requestAnimationFrame(meter);
    if (lufsEl && !document.hidden && now - lufsAt > 100) {
      lufsAt = now;
      let ms = 0; for (const a of kAn) { a.getFloatTimeDomainData(kBuf); let s = 0; for (const x of kBuf) s += x * x; ms += s / kBuf.length; }
      kHist.push([now, ms]); while (kHist.length && now - kHist[0][0] > 3000) kHist.shift();
      const avg = kHist.reduce((t, [, v]) => t + v, 0) / kHist.length, L = -0.691 + 10 * Math.log10(avg + 1e-12);
      lufsEl.textContent = L < -60 ? "\u2013 LUFS" : `${L.toFixed(1)} LUFS`;
    }
    if (AudioCore.idle(mc) || AudioCore.resting(mc, lvs[0] < 0.002 && lvs[1] < 0.002 && AudioCore.master().gain.value >= 0 && !(meterLR[0].getFloatTimeDomainData(td), td.some((v) => Math.abs(v) > 1e-4)))) return;
    const [W, H] = AudioCore.fit(mc), segs = 24, pad = 3, gap = 3, cw = (W - pad * 2 - gap) / 2, sh = (H - pad * 2) / segs;
    mg.clearRect(0, 0, W, H);
    for (let ch = 0; ch < 2; ch++) {
      meterLR[ch].getFloatTimeDomainData(td);
      let pk = 0; for (const v of td) pk = Math.max(pk, Math.abs(v));
      const x = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 48) / 48));
      lvs[ch] = x > lvs[ch] ? x : lvs[ch] * 0.92 + x * 0.08;
      for (let k = 0; k < segs; k++) {
        const on = (k + 1) / segs <= lvs[ch] + 0.001, col = k >= segs - 3 ? "255,59,47" : k >= segs - 7 ? "255,206,56" : "52,208,88";
        mg.fillStyle = on ? `rgb(${col})` : `rgba(${col},0.12)`;
        mg.fillRect(pad + ch * (cw + gap), H - pad - (k + 1) * sh + 1, cw, sh - 2);
      }
    }
  })();

  // ---------- unplugging: double-click a cable ----------
  // which cable is under the pointer, by distance to the line as drawn (the cable layer itself takes no clicks)
  function cableNear(x, y, within = 7) {
    let best = null, bd = within;
    for (const [kind, list] of [["audio", cables], ["midi", midi]]) for (const [f, t] of list) {
      const k = `${kind}|${f}|${t}`, rope = ropes.get(k), pts = prefs.cables === "rope" ? rope && rope.on && rope.p : routes[k];
      if (!pts || pts.length < 4) continue;
      for (let i = 1; i < pts.length - 2; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
        const d = Math.hypot(x - (ax + u * dx), y - (ay + u * dy));
        if (d < bd) { bd = d; best = k; }
      }
    }
    // modulation cables, sampled along their curves
    for (const [f, id] of modc) {
      const a = jackPos(space.querySelector(`[data-pb-modout="${CSS.escape(f)}"]`)), b = modPoint(id); if (!a || !b) continue;
      const pts = curvePts(a, b);
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
        const d = Math.hypot(x - (ax + u * dx), y - (ay + u * dy));
        if (d < bd) { bd = d; best = `mod|${f}|${id}`; }
      }
    }
    return best;
  }
  let lastHit = { k: "", t: 0 };
  space.addEventListener("pointermove", (e) => {
    if (e.buttons || learning) return;
    const r = space.getBoundingClientRect(), k = cableNear(e.clientX - r.left, e.clientY - r.top);
    space.classList.toggle("is-on-cable", !!k);
  }, { passive: true });
  space.addEventListener("pointerdown", (e) => {
    if (learning || e.target.closest(".pb__jack, .pb__menu, .pb__win-head")) return;
    const r = space.getBoundingClientRect(), k = cableNear(e.clientX - r.left, e.clientY - r.top); if (!k) { lastHit = { k: "", t: 0 }; return; }
    const now = performance.now();
    if (lastHit.k === k && now - lastHit.t < 450) {
      if (k.startsWith("mod|")) { const rest = k.slice(4), from = rest.split("|")[0]; unmod(from, rest.slice(from.length + 1)); }
      else {
        const [kind, from, to] = k.split("|"), list = kind === "midi" ? midi : cables, i = list.findIndex(([f, t]) => f === from && t === to);
        if (i >= 0) { remember(); list.splice(i, 1); patchSel.value = "custom"; apply(); }
      }
      lastHit = { k: "", t: 0 };
    } else lastHit = { k, t: now };
  });

  // ---------- map of the workspace ----------
  var mapEl = document.createElement("canvas"), mapQ = false, mapScale = 1;
  mapEl.className = "pb__map"; mapEl.hidden = true; mapEl.setAttribute("aria-hidden", "true"); document.body.append(mapEl);
  const mg2 = mapEl.getContext("2d");
  function drawMap() { if (!mapEl || mapQ) return; mapQ = true; requestAnimationFrame(() => { mapQ = false; paintMap(); }); }
  function paintMap() {
    const r = space.getBoundingClientRect(), W = space.clientWidth, H = space.clientHeight, onScreen = r.bottom > 120 && r.top < innerHeight - 120;
    // Auto: only when the workspace is a good deal taller than the window
    const showIt = onScreen && !narrow() && (prefs.map === "always" || (prefs.map === "auto" && H > innerHeight * 1.4));
    mapEl.hidden = !showIt; if (!showIt) return;
    let s = 150 / W; if (H * s > 240) s = 240 / H; mapScale = s;
    const mw = Math.round(W * s), mh = Math.round(H * s), dpr = Math.min(2, devicePixelRatio || 1);
    if (mapEl.width !== mw * dpr || mapEl.height !== mh * dpr) { mapEl.width = mw * dpr; mapEl.height = mh * dpr; mapEl.style.width = mw + "px"; mapEl.style.height = mh + "px"; }
    mg2.setTransform(dpr, 0, 0, dpr, 0, 0); mg2.clearRect(0, 0, mw, mh);
    mg2.fillStyle = "rgba(10,10,14,0.88)"; mg2.fillRect(0, 0, mw, mh);
    for (const n of shown()) { const w = wins[n]; mg2.fillStyle = /Multitrack|Cassette/.test(w.dataset.pbType) ? "#b9a780" : n === hot ? "#55555f" : "#34343c"; mg2.fillRect(w.offsetLeft * s, w.offsetTop * s, Math.max(2, w.offsetWidth * s), Math.max(2, w.offsetHeight * s)); }
    mg2.lineWidth = 1;
    let ci = 0;
    for (const [kind, list] of [["audio", cables], ["midi", midi]]) for (const [f, t] of list) {
      const k = `${kind}|${f}|${t}`, rope = ropes.get(k), pts = prefs.cables === "rope" ? rope && rope.p : routes[k];
      const col = kind === "midi" ? MIDI_COLOR : COLORS[ci++ % COLORS.length];
      if (!pts) continue;
      mg2.strokeStyle = col; mg2.beginPath(); pts.forEach(([x, y], j) => (j ? mg2.lineTo(x * s, y * s) : mg2.moveTo(x * s, y * s))); mg2.stroke();
    }
    const vy = Math.max(1, -r.top * s), vb = Math.min(mh - 1, (-r.top + innerHeight) * s);
    mg2.strokeStyle = "#efe6cd"; mg2.lineWidth = 1.5; mg2.strokeRect(1, vy, mw - 2, Math.max(4, vb - vy));
  }
  const mapGo = (e) => { const rr = mapEl.getBoundingClientRect(), y = (e.clientY - rr.top) / mapScale, r = space.getBoundingClientRect(); window.scrollTo({ top: scrollY + r.top + y - innerHeight / 2 }); };
  let mapDrag = false;
  mapEl.addEventListener("pointerdown", (e) => { mapDrag = true; mapEl.setPointerCapture(e.pointerId); mapGo(e); });
  mapEl.addEventListener("pointermove", (e) => { if (mapDrag) mapGo(e); });
  ["pointerup", "pointercancel"].forEach((t) => mapEl.addEventListener(t, () => { mapDrag = false; }));
  window.addEventListener("scroll", drawMap, { passive: true });
  window.addEventListener("resize", drawMap);

  // ---------- MIDI learn: any knob, fader, button or menu, from any controller ----------
  const MKEY = "patchbay-midimap", CTL = "[data-ac-knob], [data-knob], [role=slider], button, select, input[type=range]";
  let maps = {};
  try { maps = JSON.parse(localStorage.getItem(MKEY) || "{}"); } catch {}
  const saveMaps = () => localStorage.setItem(MKEY, JSON.stringify(maps));
  const ctlAt = (t) => { const el = t && t.closest && t.closest(CTL); return el && space.contains(el) && !el.closest(".pb__jack, .pb__win-head, .pb__menu") ? el : null; };
  const labelOf = (el) => { const inp = el.matches("[data-ac-knob], [data-knob]") ? el.querySelector("input") : el; return (inp && inp.getAttribute("aria-label")) || el.getAttribute("aria-label") || el.title || el.textContent.trim().slice(0, 40); };
  const ctlId = (el) => { const w = el.closest("[data-pb-win]"); return `${w ? w.dataset.pbWin : ""}|${labelOf(el)}`; };
  let ctlMap = null;
  const findCtl = (id) => {
    let el = ctlMap && ctlMap.get(id);
    if (!el || !el.isConnected) { ctlMap = new Map(); space.querySelectorAll(CTL).forEach((c) => { if (ctlAt(c)) { const k = ctlId(c); if (!ctlMap.has(k)) ctlMap.set(k, c); } }); el = ctlMap.get(id); }
    return el;
  };
  const lastV = {};
  function drive(el, id, v) {
    if (el.matches("[data-ac-knob], [data-knob], input[type=range]")) {
      const inp = el.tagName === "INPUT" ? el : el.querySelector("input"), lo = +inp.min || 0, hi = inp.max === "" ? 100 : +inp.max, st = +inp.step || 1, nv = Math.round((lo + v * (hi - lo)) / st) * st;
      if (+inp.value !== nv) { inp.value = nv; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })); }
    } else if (el.matches("[role=slider]")) el.dispatchEvent(new CustomEvent("ac-set", { detail: v }));
    else if (el.tagName === "SELECT") { const i = Math.min(el.options.length - 1, Math.floor(v * el.options.length)); if (el.selectedIndex !== i) { el.selectedIndex = i; el.dispatchEvent(new Event("change", { bubbles: true })); } }
    else if (v >= 0.5 && (lastV[id] || 0) < 0.5) el.click();
    lastV[id] = v;
  }
  let learning = false, target = null, listening = null;
  const heard = new Set();
  function listenCtl() {
    return (listening = listening || midiAccess().then((acc) => {
      if (!acc) { listening = null; return; }
      const attach = () => { for (const inp of acc.inputs.values()) if (!heard.has(inp)) { heard.add(inp); inp.addEventListener("midimessage", onCtl); } };
      attach(); acc.addEventListener("statechange", attach);
    }));
  }
  function onCtl(e) {
    if (prefs.midiIn && e.target.id !== prefs.midiIn) return;
    const [st, d1, d2] = e.data, cmd = st & 0xf0, ch = st & 15;
    let t, v;
    if (cmd === 0xb0) { t = "cc"; v = d2 / 127; } else if (cmd === 0x90 && d2 > 0) { t = "note"; v = 1; } else if (cmd === 0x80 || cmd === 0x90) { t = "note"; v = 0; } else return;
    if (learning && target) {
      if (t === "note" && !v) return;
      for (const k of Object.keys(maps)) if (maps[k].t === t && maps[k].ch === ch && maps[k].n === d1) delete maps[k];
      maps[ctlId(target)] = { t, ch, n: d1 }; saveMaps();
      target.classList.remove("is-learn-target"); target = null; markMaps();
      return;
    }
    for (const [id, m] of Object.entries(maps)) if (m.t === t && m.ch === ch && m.n === d1) { const el = findCtl(id); if (el) drive(el, id, v); }
  }
  function markMaps() {
    space.querySelectorAll("[data-cc]").forEach((el) => el.removeAttribute("data-cc"));
    for (const [id, m] of Object.entries(maps)) { const el = findCtl(id); if (el) el.dataset.cc = m.t === "cc" ? `CC${m.n}` : `N${m.n}`; }
  }
  const learnBtn = $("[data-pb-learn]");
  function setLearn(on) {
    learning = on; learnBtn.setAttribute("aria-pressed", String(on)); space.classList.toggle("is-learning", on);
    if (target) { target.classList.remove("is-learn-target"); target = null; }
    if (on) { listenCtl(); markMaps(); }
  }
  learnBtn.addEventListener("click", () => setLearn(!learning));
  // while learning, a click picks the control instead of using it; right-click forgets its mapping
  space.addEventListener("pointerdown", (e) => {
    if (!learning) return;
    const el = ctlAt(e.target); if (!el) return;
    e.preventDefault(); e.stopPropagation();
    if (target) target.classList.remove("is-learn-target");
    target = el; el.classList.add("is-learn-target");
  }, true);
  space.addEventListener("click", (e) => { if (learning && ctlAt(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);
  space.addEventListener("contextmenu", (e) => { if (!learning) return; const el = ctlAt(e.target); if (!el) return; e.preventDefault(); delete maps[ctlId(el)]; el.removeAttribute("data-cc"); saveMaps(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && learning) setLearn(false); });

  // ---------- settings ----------
  const baseNames = new Set();
  const gear = $("[data-pb-settings]"), panel = document.createElement("div");
  panel.className = "pb__set"; panel.hidden = true; bar.append(panel);
  const seg = (k, opts) => `<div class="pb__seg" data-set="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join("")}</div>`;
  panel.innerHTML = `
    <div class="pb__set-row"><span>Cables</span>${seg("cables", [["rope", "Rope"], ["grid", "Grid"]])}</div>
    <div class="pb__set-row"><span>Slack</span><input type="range" min="0" max="100" data-set="slack" aria-label="Cable slack"></div>
    <div class="pb__set-row"><span>Show cables</span>${seg("show", [["always", "Always"], ["hover", "On hover"]])}</div>
    <div class="pb__set-row"><span>Map</span>${seg("map", [["auto", "Auto"], ["always", "On"], ["off", "Off"]])}</div>
    <div class="pb__set-row"><span>Spacing</span>${seg("spacing", [["compact", "Compact"], ["roomy", "Roomy"]])}</div>
    <div class="pb__set-row"><span>Snap windows</span>${seg("snap", [["on", "On"], ["off", "Off"]])}</div>
    <div class="pb__set-head">Performance</div>
    <div class="pb__set-row"><span>Visuals</span>${seg("visuals", [["full", "Full"], ["light", "Light"], ["low", "Low"]])}</div>
    <div class="pb__set-row"><span>Saturation</span>${seg("quality", [["high", "High"], ["eco", "Eco"]])}</div>
    <div class="pb__set-row"><span>Clip finder</span>${seg("clips", [["on", "On"], ["off", "Off"]])}</div>
    <div class="pb__set-row"><span>Cable flow</span>${seg("flow", [["off", "Off"], ["on", "On"]])}</div>
    <div class="pb__set-row"><span>Sample rate</span>${seg("sampleRate", [["0", "Device"], ["48000", "48k"], ["96000", "96k"]])}</div>
    <div class="pb__set-row"><span>Export</span>${seg("exportBits", [["16", "16-bit"], ["24", "24-bit"], ["32", "32 float"]])}</div>
    <div class="pb__set-row"><span>MIDI controller</span><select class="rv__select" data-set="midiIn" aria-label="MIDI controller"><option value="">All inputs</option></select></div>
    <div class="pb__set-row pb__set-acts"><button type="button" class="rv__btn" data-act="clearmidi">Clear MIDI maps</button><button type="button" class="rv__btn" data-act="reset">Reset layout</button></div>`;
  const prefVal = (k) => (k === "snap" ? (prefs.snap ? "on" : "off") : String(prefs[k]));
  const slackIn = panel.querySelector("[data-set=slack]"), midiSel = panel.querySelector("[data-set=midiIn]");
  if (prefs.midiIn) { midiSel.append(new Option("Saved device", prefs.midiIn)); midiSel.value = prefs.midiIn; }
  function syncPanel() {
    panel.querySelectorAll(".pb__seg").forEach((sg) => sg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === prefVal(sg.dataset.set)))));
    slackIn.value = prefs.slack; slackIn.disabled = prefs.cables !== "rope";
  }
  function prefChanged(k) {
    // a new sample rate needs a new audio engine: the page reloads (the patch and tapes are kept)
    if (k === "sampleRate") { if (AudioCore.ctx().sampleRate !== (prefs.sampleRate || AudioCore.ctx().sampleRate)) setTimeout(() => location.reload(), 150); else if (!prefs.sampleRate) setTimeout(() => location.reload(), 150); return; }
    if (k === "cables") { ropes.clear(); simOn = false; draw(); }
    else if (k === "show") draw();
    else if (k === "map") drawMap();
    else if (k === "spacing") { GAP = prefs.spacing === "compact" ? 14 : 22; tidy(); }
    else if (k === "visuals" || k === "quality") AudioCore.setPerf({ [k]: prefs[k] });
    else if (k === "flow") flowSet();
    else if (k === "clips") clipSet();
  }
  panel.addEventListener("click", (e) => {
    const b = e.target.closest(".pb__seg button");
    if (b) { const k = b.parentElement.dataset.set; prefs[k] = k === "snap" ? b.dataset.v === "on" : k === "exportBits" || k === "sampleRate" ? +b.dataset.v : b.dataset.v; savePrefs(); syncPanel(); prefChanged(k); return; }
    const a = e.target.closest("[data-act]"); if (!a) return;
    if (a.dataset.act === "reset") resetLayout();
    else if (a.dataset.act === "clearmidi") { maps = {}; saveMaps(); markMaps(); }
  });
  slackIn.addEventListener("input", () => { prefs.slack = +slackIn.value; savePrefs(); wake(); });
  midiSel.addEventListener("pointerdown", async () => {
    const acc = await midiAccess(); if (!acc) return;
    const keep = prefs.midiIn;
    midiSel.replaceChildren(new Option("All inputs", ""), ...[...acc.inputs.values()].map((d) => new Option(d.name, d.id)));
    midiSel.value = keep;
  });
  midiSel.addEventListener("change", () => { prefs.midiIn = midiSel.value; savePrefs(); listenCtl(); });
  gear.addEventListener("click", () => { panel.hidden = !panel.hidden; gear.setAttribute("aria-pressed", String(!panel.hidden)); if (!panel.hidden) syncPanel(); });
  document.addEventListener("pointerdown", (e) => { if (!panel.hidden && !e.target.closest(".pb__set, [data-pb-settings]")) { panel.hidden = true; gear.setAttribute("aria-pressed", "false"); } });
  // Reset layout: the starting windows, open and unfolded, packed; added ones put away
  function resetLayout() {
    remember();
    for (const n of Object.keys(wins)) {
      if (!baseNames.has(n)) { if (!wins[n].hidden) closeWin(n); continue; }
      wins[n].hidden = false; wins[n].classList.remove("is-folded"); wins[n].querySelector("[data-pb-fold]").setAttribute("aria-pressed", "false"); power(n, true);
    }
    layout.wins = {};
    for (const n of Object.keys(wins)) { st(n).type = wins[n].dataset.pbType; if (!baseNames.has(n)) st(n).hidden = true; }
    tidy(); fillAdd();
  }

  // ---------- saved patches keep everything: windows, cables, every control, the tapes ----------
  function sdb() { return new Promise((res, rej) => { const q = indexedDB.open("patchy-sessions", 1); q.onupgradeneeded = () => q.result.createObjectStore("s"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
  async function sPut(k, v) { const db = await sdb(); await new Promise((res, rej) => { const tx = db.transaction("s", "readwrite"); tx.objectStore("s").put(v, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
  async function sGet(k) { const db = await sdb(); return new Promise((res) => { const q = db.transaction("s").objectStore("s").get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); }
  async function sDel(k) { try { const db = await sdb(); db.transaction("s", "readwrite").objectStore("s").delete(k); } catch {} }
  // controls by window and name; names used twice in one window are left alone
  function controlEls() {
    const m = new Map(), dup = new Set();
    space.querySelectorAll("input[type=range], select").forEach((el) => {
      const w = el.closest("[data-pb-win]"), label = el.getAttribute("aria-label"); if (!w || !label) return;
      const id = `${w.dataset.pbWin}|${label}`; if (m.has(id)) dup.add(id); m.set(id, el);
    });
    dup.forEach((id) => m.delete(id));
    return m;
  }
  function collect(withTapes) {
    const controls = {};
    for (const [id, el] of controlEls()) if (!el.closest(".pb__win[hidden]")) controls[id] = el.value;
    // a modulated knob is kept at the value it is modulated around
    for (const [id, b] of modBase) if (id in controls) controls[id] = String(b);
    const data = { cables: cables.map((c) => c.slice()), midi: midi.map((c) => c.slice()), modc: modc.map((c) => c.slice()), layout: JSON.parse(JSON.stringify(layout.wins)), controls, tapes: {} };
    if (withTapes) for (const [n, t] of Object.entries(AudioCore.tapes || {})) if (wins[n] && !wins[n].hidden) data.tapes[n] = t.get();
    return data;
  }
  async function saveSession(name) {
    try { await sPut(name, collect(true)); } catch { alert("This patch could not be saved in this browser."); }
  }
  async function loadSession(name) {
    const data = await sGet(name); if (data) applySession(data);
  }
  function applySession(data) {
    for (const [n, s] of Object.entries(data.layout || {})) if (!wins[n] && s.type && MULTI.has(s.type)) instantiate(s.type, n);
    layout.wins = data.layout || {};
    for (const n of Object.keys(wins)) st(n).type = wins[n].dataset.pbType;
    restoreLayout(); fillAdd();
    for (const [n, t] of Object.entries(data.tapes || {})) if (AudioCore.tapes && AudioCore.tapes[n]) AudioCore.tapes[n].set(t);
    const els = controlEls();
    for (const [id, v] of Object.entries(data.controls || {})) { const el = els.get(id); if (!el || el.value === v) continue; el.value = v; el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); }
    load({ cables: data.cables, midi: data.midi, modc: data.modc }, true);
    saveLayout();
  }

  // ---------- undo for the patcher ----------
  const past = [], future = [], undoBtn = $("[data-pb-undo]");
  let booting = true, restoring = false, lastZone = "page";
  const snapP = () => JSON.stringify({ cables, midi, modc, wins: layout.wins });
  function remember() {
    if (booting || restoring) return;
    const s = snapP(); if (past[past.length - 1] === s) return;
    past.push(s); if (past.length > 60) past.shift(); future.length = 0; undoBtn.disabled = false;
  }
  function restoreP(json) {
    restoring = true;
    const s = JSON.parse(json);
    for (const n of Object.keys(wins)) {
      // windows made after that point are put away again
      const ws = s.wins[n] || { type: wins[n].dataset.pbType, hidden: !baseNames.has(n) }, w = wins[n];
      w.hidden = !!ws.hidden; w.classList.toggle("is-folded", !!ws.fold); w.querySelector("[data-pb-fold]").setAttribute("aria-pressed", String(!!ws.fold)); power(n, !ws.off);
      if (ws.x != null && !narrow()) { sizeWin(n, space.clientWidth); w.style.left = ws.x + "px"; w.style.top = ws.y + "px"; }
      s.wins[n] = ws;
    }
    layout.wins = s.wins; cables = s.cables; midi = s.midi;
    modc.forEach(([, id]) => { if (!(s.modc || []).some(([, i]) => i === id)) restoreBase(id); }); modc = s.modc || [];
    if (menuJack) closeMenu();
    patchSel.value = "custom"; apply(); fit(); saveLayout(); fillAdd();
    restoring = false;
  }
  function undoP() { if (!past.length) return; future.push(snapP()); restoreP(past.pop()); undoBtn.disabled = !past.length; }
  function redoP() { if (!future.length) return; past.push(snapP()); restoreP(future.pop()); undoBtn.disabled = false; }
  undoBtn.disabled = true;
  undoBtn.addEventListener("click", undoP);
  document.addEventListener("pointerdown", (e) => { lastZone = e.target.closest(".pb__win-body") ? "module" : e.target.closest("[data-pb-space], [data-patchbay]") ? "patcher" : "page"; }, true);
  document.addEventListener("keydown", (e) => {
    if (lastZone !== "patcher" || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range") return;
    e.preventDefault(); if (e.shiftKey) redoP(); else undoP();
  });

  // ---------- modulation cables ----------
  // where a mod cable lands: the knob's dial (or a fader's middle)
  function modPoint(id) {
    const el = findCtl(id); if (!el || el.closest(".pb__win[hidden]")) return null;
    const t = el.querySelector("svg") || el, r = t.getBoundingClientRect(), s = space.getBoundingClientRect();
    return [r.left - s.left + r.width / 2, r.top - s.top + r.height / 2];
  }
  // points along the same curve the cable is drawn with
  function curvePts([x1, y1], [x2, y2]) {
    const W = space.clientWidth, dx = Math.min(160, Math.max(50, Math.abs(x2 - x1) * 0.45)), sag = 40 + Math.abs(x2 - x1) * 0.06, c1 = Math.min(W - 4, x1 + dx), c2 = Math.max(4, x2 - dx), out = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24, u = 1 - t; out.push([u * u * u * x1 + 3 * u * u * t * c1 + 3 * u * t * t * c2 + t * t * t * x2, u * u * u * y1 + 3 * u * u * t * (y1 + sag) + 3 * u * t * t * (y2 + sag) + t * t * t * y2]); }
    return out;
  }
  const modTarget = (t) => { const el = t && t.closest && t.closest("[data-ac-knob], [data-knob], [role=slider]"); return el && space.contains(el) && !el.closest(".pb__win-head, .pb__menu") ? el : null; };
  function connectMod(from, id) {
    if (modc.some(([f, i]) => f === from && i === id)) return;
    remember(); modc.push([from, id]); patchSel.value = "custom"; apply();
  }
  function unmod(from, id) {
    const i = modc.findIndex(([f, x]) => f === from && x === id); if (i < 0) return;
    remember(); modc.splice(i, 1);
    if (!modc.some(([, x]) => x === id)) restoreBase(id);
    patchSel.value = "custom"; apply();
  }
  function startModCable(j, e) {
    const from = jackName(j), a = jackPos(j); if (!a) return;
    temp = { kind: "mod", a, b: ptr(e) }; space.classList.add("is-modpick"); draw();
    const move = (ev) => { temp.b = ptr(ev); draw(); };
    const up = (ev) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      temp = null; space.classList.remove("is-modpick");
      const el = modTarget(document.elementFromPoint(ev.clientX, ev.clientY));
      if (el) connectMod(from, ctlId(el)); else draw();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  // Pick a knob: the next click on a knob or fader connects; anywhere else lets go
  let picking = null, swallowClick = false;
  function startPick(from) { picking = from; space.classList.add("is-modpick"); }
  function endPick() { picking = null; space.classList.remove("is-modpick"); }
  space.addEventListener("pointerdown", (e) => {
    if (!picking) return;
    const el = modTarget(e.target);
    e.preventDefault(); e.stopPropagation(); swallowClick = true;
    if (el) connectMod(picking, ctlId(el));
    endPick();
  }, true);
  space.addEventListener("click", (e) => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && picking) endPick(); });
  // the modulation clock: every source is read once a tick; several on one knob add up, around the value it was set to
  const modBase = new Map(), modLast = new Map();
  function restoreBase(id) {
    const b = modBase.get(id), el = findCtl(id);
    modBase.delete(id); modLast.delete(id);
    if (b == null || !el) return;
    if (el.matches("[role=slider]")) el.dispatchEvent(new CustomEvent("ac-set", { detail: b / 100 }));
    else { const inp = el.querySelector("input[type=range]"); if (inp) { inp.value = b; inp.dispatchEvent(new Event("input", { bubbles: true })); } }
  }
  function applyMod(id, off) {
    const el = findCtl(id); if (!el) return;
    if (el.matches("[role=slider]")) {
      const now = +el.getAttribute("aria-valuenow");
      if (!modLast.has(id) || now !== modLast.get(id)) modBase.set(id, now); // moved by hand: the new centre
      const v = Math.round(Math.max(0, Math.min(100, modBase.get(id) + off * 100)));
      if (v !== now) el.dispatchEvent(new CustomEvent("ac-set", { detail: v / 100 }));
      modLast.set(id, +el.getAttribute("aria-valuenow"));
      return;
    }
    const inp = el.querySelector("input[type=range]"); if (!inp) return;
    const lo = +inp.min || 0, hi = inp.max === "" ? 100 : +inp.max, stp = +inp.step || 1, now = +inp.value;
    if (!modLast.has(id) || Math.abs(now - modLast.get(id)) > stp / 2) modBase.set(id, now);
    const v = Math.round(Math.max(lo, Math.min(hi, modBase.get(id) + off * (hi - lo))) / stp) * stp;
    if (v !== now) { inp.value = v; inp.dispatchEvent(new Event("input", { bubbles: true })); }
    modLast.set(id, +inp.value);
  }
  setInterval(() => {
    const now = performance.now(), cur = {};
    for (const n of Object.keys(modSources)) if (wins[n] && !wins[n].hidden && !AudioCore.isBypassed(n)) cur[n] = modSources[n].value(now);
    if (!modc.length) return;
    const sum = new Map();
    for (const [f, id] of modc) { if (!(f in cur)) continue; const s = modSources[f]; sum.set(id, (sum.get(id) || 0) + cur[f] * s.depth() * (s.uni ? 1 : 0.5)); }
    for (const [id, off] of sum) applyMod(id, off);
    for (const id of [...modBase.keys()]) if (!sum.has(id)) restoreBase(id); // a source switched off lets its knobs go back
  }, 16);

  // ---------- cable flow (a setting): dots run along each cable from output to input, faster and brighter the louder
  // the sound in it; MIDI cables pulse when a message passes. Each source is listened to through a small tap.
  let flowOn = false, flowLast = 0, flowMeas = 0;
  AudioCore.onMidi((from) => { if (flowOn) flowMidi[from] = 1; });
  function flowSet() {
    const want = prefs.flow === "on";
    if (!want) { for (const [n, a] of flowTaps) AudioCore.untap(n, a.an); flowTaps.clear(); }
    if (want && !flowOn) { flowOn = true; flowLast = performance.now(); requestAnimationFrame(flowTick); }
    flowOn = want; draw();
  }
  function flowTick(now) {
    if (!flowOn) return;
    requestAnimationFrame(flowTick);
    const dt = Math.min(0.1, (now - flowLast) / 1000); flowLast = now;
    if (AudioCore.idle(space)) return;
    // tap what each audio cable carries (made as cables appear, let go when they go)
    const srcs = new Set(cables.map(([f]) => f));
    for (const n of srcs) if (!flowTaps.has(n) && AudioCore.module(n) && AudioCore.module(n).out) { const an = ctx.createAnalyser(); an.fftSize = 512; AudioCore.tap(n, an); flowTaps.set(n, { an, buf: new Float32Array(512) }); }
    for (const [n, a] of flowTaps) if (!srcs.has(n)) { AudioCore.untap(n, a.an); flowTaps.delete(n); }
    if (now - flowMeas > 50) {
      flowMeas = now;
      for (const [n, a] of flowTaps) { a.an.getFloatTimeDomainData(a.buf); let s = 0; for (let i = 0; i < a.buf.length; i += 2) s += a.buf[i] * a.buf[i]; const db = 10 * Math.log10(s / (a.buf.length / 2) + 1e-12); const v = Math.max(0, Math.min(1, (db + 54) / 42)); flowLvl[n] = v > (flowLvl[n] || 0) ? v : (flowLvl[n] || 0) * 0.8 + v * 0.2; }
    }
    for (const n of srcs) flowOff[n] = ((flowOff[n] || 0) + dt * (14 + 110 * (flowLvl[n] || 0))) % 1000;
    for (const [n, v] of Object.entries(flowMidi)) { flowOff[n] = ((flowOff[n] || 0) + dt * (20 + 90 * v)) % 1000; flowMidi[n] = v * Math.pow(0.02, dt); }
    over.querySelectorAll(".pb__flow").forEach((el) => { const f = el.dataset.f, m = el.classList.contains("pb__flow--midi"); el.style.strokeDashoffset = `${-(flowOff[f] || 0)}px`; el.style.opacity = flowOp(m ? "midi" : "audio", f); });
  }
  if (prefs.flow === "on") setTimeout(flowSet);

  // ---------- clip finder (a setting, on by default): a sample-accurate peak meter (public/dsp/peak.js) on every audio
  // cable's source. Over 0 dBFS the saturating stages start to bend the sound (soft: amber); past +12 dBFS even their
  // headroom runs out and the wave flattens (hard: red). The cable and its jack light up and hovering shows the peak;
  // peaks are held 3 seconds. Output shows the master limiter's gain reduction and CLIP when the final soft clip works.
  // one meter node with 16 inputs: input 15 is the master limiter's output, the rest are handed to cable sources
  const peaks = new Map(), slotFns = new Array(16); let meterNode = null, masterPkAt = 0, peakReady = false;
  function meter() {
    if (meterNode) return meterNode;
    const sink = ctx.createGain(); sink.gain.value = 0; sink.connect(ctx.destination);
    meterNode = new AudioWorkletNode(ctx, "pb-peak", { numberOfInputs: 16, numberOfOutputs: 1, outputChannelCount: [1] });
    meterNode.port.onmessage = (e) => { const a = e.data; for (let k = 0; k < 16; k++) if (slotFns[k]) slotFns[k](a[k]); };
    meterNode.connect(sink);
    return meterNode;
  }
  function peakNode(onPk, slot) {
    if (slot == null) { slot = slotFns.findIndex((f, i) => !f && i < 15); if (slot < 0) return null; }
    const g = ctx.createGain(); g.connect(meter(), 0, slot); slotFns[slot] = onPk; g.slot = slot;
    return g;
  }
  const freePeak = (g) => { g.disconnect(); slotFns[g.slot] = null; };
  function clipSet() {
    if (prefs.clips === "off") {
      for (const [n, node] of peaks) { AudioCore.untap(n, node); freePeak(node); }
      peaks.clear(); for (const k of Object.keys(clipSt)) delete clipSt[k];
      space.querySelectorAll("[data-clip]").forEach((j) => { j.removeAttribute("data-clip"); j.removeAttribute("data-peak"); });
      clipOut.textContent = ""; draw(); return;
    }
    dspLoad("peak.js").then(() => {
      peakReady = true;
      if (!slotFns[15] && AudioCore.master() && AudioCore._lim) AudioCore._lim.connect(peakNode((v) => { if (v > 0.9) masterPkAt = performance.now(); }, 15));
      clipSync();
    }).catch(() => {});
  }
  function clipSync() {
    if (prefs.clips === "off" || !peakReady) return;
    const srcs = new Set(cables.map(([f]) => f));
    for (const n of srcs) if (!peaks.has(n) && AudioCore.module(n) && AudioCore.module(n).out) {
      const s = { hold: 0, at: 0 };
      const node = peakNode((v) => { const now = performance.now(); if (v >= s.hold || now - s.at > 3000) { s.hold = v; s.at = now; } });
      if (!node) continue;
      clipSt[n] = s; AudioCore.tap(n, node); peaks.set(n, node);
    }
    for (const [n, node] of peaks) if (!srcs.has(n)) { AudioCore.untap(n, node); freePeak(node); peaks.delete(n); delete clipSt[n]; }
  }
  const clipOut = $("[data-pb-clipst]");
  let clipLast = "";
  setInterval(() => {
    if (prefs.clips === "off" || document.hidden) return;
    if (peaks.size !== new Set(cables.map(([f]) => f)).size) clipSync();
    const sig = Object.keys(clipSt).map((n) => n + ":" + clipState(n)).join("|");
    if (sig !== clipLast) {
      clipLast = sig;
      for (const n of Object.keys(clipSt)) {
        const j = space.querySelector(`[data-pb-out="${CSS.escape(n)}"]`), cs = clipState(n); if (!j) continue;
        if (cs) { j.dataset.clip = cs; j.dataset.peak = dbfs(clipSt[n].hold).replace(" dBFS", ""); } else { j.removeAttribute("data-clip"); j.removeAttribute("data-peak"); }
      }
      draw();
    }
    // every audio cable shows its peak on hover
    over.querySelectorAll("path.pb__cable[data-f]").forEach((c) => { const s = clipSt[c.dataset.f], t = c.firstElementChild; if (!s || !t) return; const cs = clipState(c.dataset.f); t.textContent = `${c.dataset.f} to ${c.dataset.t}: peak ${dbfs(s.hold)}${cs ? `, ${cs} clipping` : ""}`; });
    const lim = AudioCore._lim, red = lim ? lim.reduction : 0, clip = performance.now() - masterPkAt < 1500;
    clipOut.textContent = (red < -0.3 ? `LIM ${red.toFixed(1)} dB` : "") + (clip ? (red < -0.3 ? " \u00b7 " : "") + "CLIP" : "");
    clipOut.classList.toggle("is-clip", clip); clipOut.classList.toggle("is-lim", red < -0.3);
  }, 150);
  if (prefs.clips !== "off") setTimeout(clipSet);
  // ---------- links: the patch (windows, cables, controls; not the tape) in the address ----------
  const shareBtn = $("[data-pb-share]");
  const b64u = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const unb64u = (t) => { const s = atob(t.replace(/-/g, "+").replace(/_/g, "/")), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; };
  async function packLink(data) {
    const raw = new TextEncoder().encode(JSON.stringify(data));
    if (!window.CompressionStream) return "j" + b64u(raw);
    const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    return "z" + b64u(z);
  }
  async function unpackLink(s) {
    const bytes = unb64u(s.slice(1));
    const raw = s[0] === "z" ? new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()) : bytes;
    return JSON.parse(new TextDecoder().decode(raw));
  }
  shareBtn.addEventListener("click", async () => {
    const url = `${location.origin}${location.pathname}#p=${await packLink(collect(false))}`;
    try { await navigator.clipboard.writeText(url); shareBtn.classList.add("is-done"); shareBtn.title = "Link copied"; setTimeout(() => { shareBtn.classList.remove("is-done"); shareBtn.title = "Copy a link to this patch"; }, 1600); }
    catch { prompt("Copy this link", url); }
  });

  // ---------- render: every module's output and the mix as WAVs, the MIDI as a file, in one zip ----------
  const renderBtn = $("[data-pb-render]");
  let rendering = null;
  const safeName = (n) => n.replace(/[^\w\- ]+/g, "").trim() || "stem";
  function wavBytes(chs, sr) {
    const n = chs[0].length, ch = chs.length, v = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, "RIFF"); v.setUint32(4, 36 + n * ch * 2, true); ws(8, "WAVE"); ws(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); ws(36, "data"); v.setUint32(40, n * ch * 2, true);
    for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, chs[c][i])) * 32767, true);
    return new Uint8Array(v.buffer);
  }
  // a Standard MIDI File, one track per module that sent notes
  function smf(bySrc, t0, bpm) {
    const PPQ = 480, vlq = (n) => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
    const str = (s) => [...new TextEncoder().encode(s)];
    const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const chunk = (id, data) => [...str(id), ...u32(data.length), ...data];
    const tempo = Math.round(60000000 / bpm);
    const tracks = [[0, 0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255, 0, 0xff, 0x2f, 0]];
    for (const [name, evs] of Object.entries(bySrc)) {
      const d = [0, 0xff, 0x03, ...vlq(str(name).length), ...str(name)];
      let last = 0;
      for (const { msg, t } of evs) {
        const tick = Math.max(0, Math.round(((t - t0) / 60000) * bpm * PPQ)), ch = Math.max(0, Math.min(15, (msg.ch || 1) - 1));
        let ev = null;
        if (msg.type === "on") ev = [0x90 | ch, msg.note & 127, (msg.vel || 100) & 127];
        else if (msg.type === "off") ev = [0x80 | ch, msg.note & 127, 0];
        else if (msg.type === "cc") ev = [0xb0 | ch, msg.cc & 127, msg.value & 127];
        if (!ev) continue;
        d.push(...vlq(tick - last), ...ev); last = tick;
      }
      d.push(0, 0xff, 0x2f, 0); tracks.push(d);
    }
    return new Uint8Array([...chunk("MThd", [0, 1, 0, tracks.length, (PPQ >> 8) & 255, PPQ & 255]), ...tracks.flatMap((t) => chunk("MTrk", t))]);
  }
  // a plain (stored) zip
  function zip(files) {
    const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (d) => { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = crcT[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const parts = [], central = []; let off = 0;
    const h16 = (v, o, n) => v.setUint16(o, n, true), h32 = (v, o, n) => v.setUint32(o, n, true);
    for (const f of files) {
      const name = new TextEncoder().encode(f.name), c = crc(f.data), lh = new DataView(new ArrayBuffer(30));
      h32(lh, 0, 0x04034b50); h16(lh, 4, 20); h32(lh, 14, c); h32(lh, 18, f.data.length); h32(lh, 22, f.data.length); h16(lh, 26, name.length);
      parts.push(new Uint8Array(lh.buffer), name, f.data);
      const ch = new DataView(new ArrayBuffer(46));
      h32(ch, 0, 0x02014b50); h16(ch, 4, 20); h16(ch, 6, 20); h32(ch, 16, c); h32(ch, 20, f.data.length); h32(ch, 24, f.data.length); h16(ch, 28, name.length); h32(ch, 42, off);
      central.push(new Uint8Array(ch.buffer), name);
      off += 30 + name.length + f.data.length;
    }
    const size = central.reduce((s, b) => s + b.length, 0), end = new DataView(new ArrayBuffer(22));
    h32(end, 0, 0x06054b50); h16(end, 8, files.length); h16(end, 10, files.length); h32(end, 12, size); h32(end, 16, off);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
  }
  renderBtn.addEventListener("click", async () => {
    if (rendering) return finishRender();
    await AudioCore.wake(); await tapeCapLoad(capBase());
    const mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination);
    const frame0 = Math.round((ctx.currentTime + 0.05) * ctx.sampleRate);
    const grab = () => { const n = new AudioWorkletNode(ctx, "tape-cap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] }), chunks = []; n.port.onmessage = (e) => chunks.push(e.data); n.port.postMessage(frame0); n.connect(mute); return { n, chunks }; };
    const stems = {};
    for (const name of AudioCore.modules()) { const m = AudioCore.module(name), w = winOf(name); if (!m || !m.out || (w && w.hidden)) continue; stems[name] = grab(); AudioCore.tap(name, stems[name].n); }
    const mix = grab(); AudioCore.master().connect(mix.n);
    const midiEv = [], off = AudioCore.onMidi((from, msg) => midiEv.push({ from, msg: { ...msg }, t: msg.at != null ? performance.now() + (msg.at - ctx.currentTime) * 1000 : performance.now() }));
    rendering = { stems, mix, midiEv, off, t0: performance.now() + 50, frame0, mute, bpm: AudioCore.transport().bpm };
    renderBtn.setAttribute("aria-pressed", "true"); renderBtn.title = "Stop and save the stems";
  });
  async function finishRender() {
    const R = rendering; rendering = null;
    renderBtn.setAttribute("aria-pressed", "false"); renderBtn.title = "Render stems";
    const end = Math.round(ctx.currentTime * ctx.sampleRate), all = [["Mix", R.mix], ...Object.entries(R.stems)];
    for (const [, s] of all) s.n.port.postMessage(Infinity);
    R.off();
    await new Promise((r) => setTimeout(r, 160));
    for (const name of Object.keys(R.stems)) AudioCore.untap(name, R.stems[name].n);
    try { AudioCore.master().disconnect(R.mix.n); } catch {}
    const n = end - R.frame0; if (n <= 0) return;
    const files = [];
    for (const [name, s] of all) {
      const l = new Float32Array(n), r = new Float32Array(n); let pk = 0;
      for (const c of s.chunks) { const o = c.t - R.frame0; for (let i = 0; i < c.l.length; i++) { const j = o + i; if (j >= 0 && j < n) { l[j] = c.l[i]; r[j] = c.r[i]; pk = Math.max(pk, Math.abs(c.l[i]), Math.abs(c.r[i])); } } }
      s.n.disconnect();
      if (pk < 1e-4 && name !== "Mix") continue; // silent stems are left out
      files.push({ name: `${safeName(name)}.wav`, data: new Uint8Array(await AudioCore.wav([l, r], ctx.sampleRate).arrayBuffer()) });
    }
    const bySrc = {};
    for (const e of R.midiEv.sort((a, b) => a.t - b.t)) (bySrc[e.from] = bySrc[e.from] || []).push(e);
    if (Object.keys(bySrc).length) files.push({ name: "MIDI.mid", data: smf(bySrc, R.t0, R.bpm) });
    R.mute.disconnect();
    const a = document.createElement("a"); a.href = URL.createObjectURL(zip(files)); a.download = "Patchy Lab render.zip"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---------- start ----------
  $$(".pb__space > [data-pb-win]").forEach((w) => { baseNames.add(w.dataset.pbWin); setupWindow(w.dataset.pbWin, w); });
  // solo: the input's controls become a row at the top of the module (the Audio In window itself stays out of sight)
  if (SOLO) {
    const ai = $(".pb__space > [data-pb-win='Audio In']"), mod = $$(".pb__space > [data-pb-win]").find((w) => !["Audio In", "Output"].includes(w.dataset.pbWin));
    if (ai && mod) { const row = document.createElement("div"); row.className = "pb__solo-in"; const lbl = document.createElement("span"); lbl.className = "pb__solo-lbl"; lbl.textContent = "Input"; row.append(lbl, ...ai.querySelector(".pb__win-body").childNodes); mod.querySelector(".pb__win-body").prepend(row); }
  }
  if (Object.keys(maps).length && navigator.permissions) navigator.permissions.query({ name: "midi" }).then((q) => { if (q.state === "granted") listenCtl(); }).catch(() => {});
  // instances made on earlier visits
  // (a solo page always starts as built: just its module, nothing saved from before)
  if (SOLO) layout = { wins: {}, over: false };
  else for (const [n, s] of Object.entries(layout.wins)) if (!wins[n] && s.type && MULTI.has(s.type)) instantiate(s.type, n);
  fillAdd();
  let cur = null;
  if (!SOLO) try { cur = JSON.parse(localStorage.getItem(CKEY) || "null"); } catch {}
  // lay out once the panels inside have their sizes, then put back the patch as it was left
  requestAnimationFrame(() => requestAnimationFrame(() => {
    restoreLayout();
    const sel = cur && cur.sel && (cur.sel === "custom" || cur.sel.startsWith("b:") && BUILT[cur.sel.slice(2)] || cur.sel.startsWith("u:")) ? cur.sel : "b:" + FIRST;
    fill(sel);
    load(cur && Array.isArray(cur.cables) ? cur : BUILT[FIRST], false);
    fillAdd();
    // a shared link opens its patch (then the address goes back to normal)
    const link = !SOLO && location.hash.match(/^#p=([zj][\w-]+)$/);
    if (link) unpackLink(link[1]).then((d) => { applySession(d); history.replaceState(null, "", location.pathname + location.search); fill("custom"); }).catch(() => {}).finally(() => { booting = false; });
    else booting = false;
  }));
});
