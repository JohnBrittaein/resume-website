// Patchy Lab's module kit: what the modules in src/modules/ share with each other and with the patcher
// (src/js/patchbay.js): knob binding and the knob values the patcher saves, worklet loading (a module's dsp/
// folder is served at /dsp/), tempo sync, the dry/wet pair, and the modulation sources. Only where there is a patcher.
const PB = { on: !!document.querySelector("[data-patchbay]") };
if (PB.on) {
  const ctx = AudioCore.ctx(), space = document.querySelector("[data-pb-space]");
  const lerpExp = (a, b, x) => a * Math.pow(b / a, x);
  const knobs = {}, val = {}, filters = {};
  function bindKnobs(w, name, set) {
    knobs[name] = knobs[name] || {}; val[name] = val[name] || {};
    w.querySelectorAll("[data-pb-knob]").forEach((el) => {
      const k = el.dataset.pbKnob, out = el.querySelector("output");
      knobs[name][k] = AudioCore.knob(el, (v) => { val[name][k] = v; out.textContent = set[k](v); });
      val[name][k] = knobs[name][k].get(); out.textContent = set[k](val[name][k]);
    });
  }
  // two echoes with a world to them: a loop of tape (src/modules/tape-loop/dsp) and a bouncing ball (src/modules/bounce/dsp).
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
    AudioCore.register(name, { in: input, out: AudioCore.safe(ctx, out) });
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
  // the window a module (or one of its jacks) lives in
  const winOf = (n) => { const j = space.querySelector(`[data-pb-modout="${CSS.escape(n)}"], [data-pb-out="${CSS.escape(n)}"], [data-pb-in="${CSS.escape(n)}"], [data-pb-mout="${CSS.escape(n)}"], [data-pb-min="${CSS.escape(n)}"]`); return j && j.closest("[data-pb-win]"); };
  Object.assign(PB, { winOf, lerpExp, knobs, val, filters, bindKnobs, dspLoad, NOTE_DIVS, synced, syncSwitch, fmtT, dryWet, capBase, modSources, DIVS, lfoHz, envMs, fmtMs, modView });
}
