// Scope: a vintage oscilloscope (wave, left and right, X/Y, spectrum) with phosphor colours.
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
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
      const list = ["", ...AudioCore.modules().filter((n) => n !== name && AudioCore.module(n).out && !(PB.winOf(n) && PB.winOf(n).hidden))];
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
  AudioCore.defineType("Scope", initScope);
}
