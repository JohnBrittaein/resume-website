// Filter: a four-pole ladder with saturating resonance and Drive (dsp/ladder.js).
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
  // the Filter: a four-pole ladder with saturating resonance (dsp/ladder.js); the browser's own
  // filter stands in until it has loaded
  const ladderLoad = () => dspLoad("ladder.js");
  function initFilter(w, name) {
    const fIn = ctx.createGain(), biq = ctx.createBiquadFilter(), fOut = ctx.createGain();
    fIn.connect(biq).connect(fOut);
    AudioCore.register(name, { in: fIn, out: AudioCore.safe(ctx, fOut) });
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
  AudioCore.defineType("Filter", initFilter);
}
