// Envelope: a modulation source played by MIDI notes (attack, decay, sustain, release).
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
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
  AudioCore.defineType("Envelope", initEnv);
}
