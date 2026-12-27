// Bounce: every sound drops a ball and each bounce is an echo (dsp/bounce.js).
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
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
  AudioCore.defineType("Bounce", initBounce);
}
