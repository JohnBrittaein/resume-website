// Tape Loop: a loop of tape with a record head and four movable playback heads (dsp/tapeloop.js).
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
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
  AudioCore.defineType("Tape Loop", initTapeLoop);
}
