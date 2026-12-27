// LFO: a modulation source; its jack moves any knob it is patched to.
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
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
  AudioCore.defineType("LFO", initLFO);
}
