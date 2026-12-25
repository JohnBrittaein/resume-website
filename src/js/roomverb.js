// Roomverb on /music/roomverb/: draw a room's floor plan, set its height and materials, place a
// speaker and a listener, and hear it. Early reflections come from the image-source method (each
// echo path off the walls, floor and ceiling, per frequency band); the late tail decays at the
// rate Sabine's formula gives for the room's volume and absorption. The two make a stereo impulse
// response that a ConvolverNode applies to the source.
document.querySelectorAll("[data-roomverb]").forEach((root) => {
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const status = $("[data-rv-status]");
  const say = (t) => { status.textContent = t; };

  // ---------- materials: absorption per octave band (125 Hz .. 4 kHz) ----------
  const BANDS = [125, 250, 500, 1000, 2000, 4000];
  const MATERIALS = {
    Concrete: [0.01, 0.01, 0.02, 0.02, 0.02, 0.03],
    Brick: [0.03, 0.03, 0.03, 0.04, 0.05, 0.07],
    Stone: [0.02, 0.02, 0.03, 0.04, 0.05, 0.05],
    Tile: [0.01, 0.01, 0.01, 0.02, 0.02, 0.02],
    Plaster: [0.14, 0.1, 0.06, 0.05, 0.04, 0.03],
    Drywall: [0.29, 0.1, 0.05, 0.04, 0.07, 0.09],
    Wood: [0.15, 0.11, 0.1, 0.07, 0.06, 0.07],
    Glass: [0.18, 0.06, 0.04, 0.03, 0.02, 0.02],
    Carpet: [0.08, 0.24, 0.57, 0.69, 0.71, 0.73],
    Curtains: [0.07, 0.31, 0.49, 0.75, 0.7, 0.6],
    "Acoustic panels": [0.25, 0.6, 0.9, 0.95, 0.95, 0.9],
  };
  const FURNISH = [0.3, 0.4, 0.5, 0.55, 0.6, 0.6];
  const AIR = [0, 0, 0.0006, 0.001, 0.0024, 0.0072]; // air absorption, 1/m (as 4m in Sabine)

  // ---------- rooms ----------
  const rect = (w, d) => [[0, 0], [w, 0], [w, d], [0, d]];
  const ROOMS = {
    Studio: { pts: rect(5, 4), h: 3, walls: "Drywall", floor: "Carpet", ceiling: "Acoustic panels", furn: 30 },
    "Living room": { pts: rect(6, 4.5), h: 2.6, walls: "Plaster", floor: "Wood", ceiling: "Plaster", furn: 60 },
    Bathroom: { pts: rect(2.6, 2), h: 2.4, walls: "Tile", floor: "Tile", ceiling: "Plaster", furn: 12 },
    "L-shape": { pts: [[0, 0], [9, 0], [9, 4], [4, 4], [4, 9], [0, 9]], h: 3, walls: "Brick", floor: "Wood", ceiling: "Plaster", furn: 30 },
    Hall: { pts: [[0, 0], [24, 0], [26, 7], [24, 16], [0, 16], [-2, 8]], h: 12, walls: "Wood", floor: "Wood", ceiling: "Plaster", furn: 50 },
    Cathedral: { pts: [[0, 6], [18, 6], [18, 0], [26, 0], [26, 6], [44, 6], [44, 14], [26, 14], [26, 20], [18, 20], [18, 14], [0, 14]], h: 24, walls: "Stone", floor: "Stone", ceiling: "Stone", furn: 15 },
    Corridor: { pts: rect(30, 2.2), h: 2.8, walls: "Concrete", floor: "Tile", ceiling: "Concrete", furn: 0 },
  };
  let room = null, src = null, lis = null;

  // ---------- geometry ----------
  const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a) / 2; };
  const perim = (p) => p.reduce((s, q, i) => s + Math.hypot(p[(i + 1) % p.length][0] - q[0], p[(i + 1) % p.length][1] - q[1]), 0);
  const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const centroid = (p) => { let x = 0, y = 0; p.forEach((q) => { x += q[0]; y += q[1]; }); return [x / p.length, y / p.length]; };
  function mirror(pt, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const t = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / L;
    const px = a[0] + t * dx, py = a[1] + t * dy;
    return [2 * px - pt[0], 2 * py - pt[1]];
  }
  // where the segment p->q crosses wall a-b (null if it doesn't, within the wall)
  function cross(p, q, a, b) {
    const r = [q[0] - p[0], q[1] - p[1]], s = [b[0] - a[0], b[1] - a[1]], den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((a[0] - p[0]) * s[1] - (a[1] - p[1]) * s[0]) / den, u = ((a[0] - p[0]) * r[1] - (a[1] - p[1]) * r[0]) / den;
    return t > 1e-6 && t < 1 - 1e-6 && u >= 0 && u <= 1 ? [p[0] + t * r[0], p[1] + t * r[1]] : null;
  }

  // 2D image sources up to order N, each checked by tracing its path back from the listener
  function images2D(pts, S, R, N) {
    const walls = pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
    const out = [{ img: S, seq: [], path: [S, R] }];
    let gen = [{ img: S, seq: [] }];
    for (let o = 1; o <= N; o++) {
      const next = [];
      for (const g of gen) for (let w = 0; w < walls.length; w++) {
        if (g.seq[g.seq.length - 1] === w) continue;
        // the image must be behind the wall as seen from the previous image
        next.push({ img: mirror(g.img, walls[w][0], walls[w][1]), seq: [...g.seq, w], parent: g });
      }
      for (const n of next) {
        // trace: listener -> last wall -> ... -> source
        const path = [R];
        let cur = R, node = n, ok = true;
        for (let k = n.seq.length - 1; k >= 0; k--) {
          const [a, b] = walls[n.seq[k]];
          const hit = cross(cur, node.img, a, b);
          if (!hit) { ok = false; break; }
          path.push(hit); cur = hit; node = node.parent;
        }
        if (ok) { path.push(S); out.push({ img: n.img, seq: n.seq, path: path.reverse() }); }
      }
      gen = next;
      if (gen.length > 6000) break;
    }
    return out;
  }

  // ---------- impulse response ----------
  // RBJ band-pass (constant 0 dB peak), run in place
  function bandpass(x, f0, sr, Q = 1.1) {
    const w = (2 * Math.PI * f0) / sr, al = Math.sin(w) / (2 * Q), c = Math.cos(w);
    const b0 = al, b2 = -al, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const y = (b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
    }
  }
  function rt60(r) {
    const A = area(r.pts), V = A * r.h, Sw = perim(r.pts) * r.h;
    return BANDS.map((_, b) => {
      const abs = Sw * MATERIALS[r.walls][b] + A * MATERIALS[r.floor][b] + A * MATERIALS[r.ceiling][b] + (r.furn / 100) * A * FURNISH[b] + 4 * AIR[b] * V;
      return Math.min(12, (0.161 * V) / Math.max(abs, 1e-3));
    });
  }
  let lastPaths = [], irSr = 48000;
  function computeIR(sr) {
    const r = room, T = rt60(r), len = Math.min(Math.round(sr * Math.min(8, Math.max(...T) * 1.1 + 0.1)), sr * 8);
    const zS = 1.5, zR = 1.5, H = r.h;
    // listener ears 9 cm either side
    const ears = [[lis[0] - 0.09, lis[1]], [lis[0] + 0.09, lis[1]]];
    const N = r.pts.length > 8 ? 2 : 3;
    const out = [new Float32Array(len), new Float32Array(len)];
    // z images: reflections off floor and ceiling, with the count of each
    const zImgs = [];
    for (let m = -3; m <= 3; m++) {
      // 2mH + zS: |m| floor and |m| ceiling hits; 2mH - zS: one more floor hit below, one more ceiling hit above
      zImgs.push({ z: 2 * m * H + zS, fl: Math.abs(m), ce: Math.abs(m) });
      zImgs.push({ z: 2 * m * H - zS, fl: m >= 1 ? m - 1 : 1 - m, ce: m >= 1 ? m : -m });
    }
    const wallA = MATERIALS[r.walls], flA = MATERIALS[r.floor], ceA = MATERIALS[r.ceiling];
    let tEarly = 0;
    ears.forEach((R, c) => {
      const imgs = images2D(r.pts, src, R, N);
      if (c === 0) lastPaths = imgs;
      const bandsBuf = BANDS.map(() => new Float32Array(len));
      for (const im of imgs) {
        const d2 = Math.hypot(im.img[0] - R[0], im.img[1] - R[1]), nw = im.seq.length;
        for (const zi of zImgs) {
          const order = nw + zi.fl + zi.ce;
          if (order > N + 2) continue;
          const d = Math.hypot(d2, zi.z - zR), t = d / 343, i = Math.round(t * sr);
          if (i >= len) continue;
          tEarly = Math.max(tEarly, t);
          for (let b = 0; b < BANDS.length; b++) {
            const g = Math.pow(1 - wallA[b], nw / 2) * Math.pow(1 - flA[b], zi.fl / 2) * Math.pow(1 - ceA[b], zi.ce / 2) * Math.exp(-AIR[b] * d) / Math.max(d, 0.3);
            bandsBuf[b][i] += g;
          }
        }
      }
      // late tail: decaying noise per band, joined to the early part where its density runs out
      const tMix = Math.min(0.15, Math.max(0.02, 0.0015 * Math.sqrt(area(r.pts) * r.h)));
      const iMix = Math.round(tMix * sr);
      let seed = 1234567 + c * 7654321;
      for (let b = 0; b < BANDS.length; b++) {
        const e = bandsBuf[b];
        bandpass(e, BANDS[b], sr);
        // level of the early part just before the mixing time sets where the tail starts
        let s2 = 0, n = 0;
        for (let i = Math.max(0, iMix - Math.round(0.02 * sr)); i < iMix; i++) { s2 += e[i] * e[i]; n++; }
        const start = Math.max(Math.sqrt(s2 / Math.max(1, n)), 1e-5 / Math.max(1, T[b])), k = 6.91 / (T[b] * sr);
        const tail = new Float32Array(len), dec = Math.exp(-k);
        let env = start * 3.4;
        for (let i = 0; i < len; i++) {
          seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
          const fade = i < iMix ? (i / iMix) * (i / iMix) : 1;
          if (i >= iMix) env *= dec;
          tail[i] = ((seed >>> 0) / 4294967296 - 0.5) * env * fade;
        }
        bandpass(tail, BANDS[b], sr);
        for (let i = 0; i < len; i++) out[c][i] += e[i] + tail[i];
      }
    });
    // normalise
    let pk = 0; for (const ch of out) for (const v of ch) pk = Math.max(pk, Math.abs(v));
    if (pk > 0) for (const ch of out) for (let i = 0; i < len; i++) ch[i] *= 0.9 / pk;
    irSr = sr;
    return { out, T, tEarly };
  }

  // ---------- audio ----------
  let A = null;
  async function audio() {
    if (A) return A;
    const ctx = await AudioCore.wake();
    const input = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), conv = ctx.createConvolver(), out = ctx.createGain();
    conv.normalize = true;
    input.connect(dry).connect(out);
    input.connect(conv).connect(wet).connect(out);
    out.connect(ctx.destination);
    A = { ctx, input, dry, wet, conv, out, src: null };
    AudioCore.publish("Roomverb", out);
    setMix();
    rebuild(true);
    return A;
  }
  function setMix() {
    if (!A) return;
    const m = mixK.get() / 100, t = A.ctx.currentTime;
    A.dry.gain.setTargetAtTime(Math.cos((m * Math.PI) / 2), t, 0.02);
    A.wet.gain.setTargetAtTime(Math.sin((m * Math.PI) / 2) * 1.4, t, 0.02);
  }
  let irData = null, rebuildT = 0;
  function rebuild(now) {
    clearTimeout(rebuildT);
    rebuildT = setTimeout(() => {
      const sr = A ? A.ctx.sampleRate : 48000, t0 = performance.now();
      const { out, T, tEarly } = computeIR(sr);
      irData = out;
      if (A) {
        const buf = A.ctx.createBuffer(2, out[0].length, sr);
        buf.copyToChannel(out[0], 0); buf.copyToChannel(out[1], 1);
        A.conv.buffer = buf;
      }
      const V = area(room.pts) * room.h;
      $("[data-rv-rt]").textContent = `${T[2].toFixed(2)} s`;
      $("[data-rv-vol]").textContent = `${V < 1000 ? V.toFixed(0) : (V / 1000).toFixed(1) + "k"} m\u00b3`;
      $("[data-rv-echo]").textContent = `${(Math.hypot(src[0] - lis[0], src[1] - lis[1]) / 0.343).toFixed(0)} ms`;
      drawPlan(); drawIR(T);
      if (performance.now() - t0 > 400) say("That room takes a moment to work out.");
    }, now ? 0 : 120);
  }

  // ---------- sources ----------
  const srcSel = $("[data-rv-source]"), playBtn = $("[data-rv-play]"), fileIn = $("[data-rv-file]");
  let fileBuf = null, micStream = null, playing = false;
  function clapBuffer(ctx) {
    const sr = ctx.sampleRate, len = Math.round(sr * 0.25), b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0);
    // a hand clap: a few quick noise bursts, band-limited around 1-2 kHz
    let seed = 99;
    for (const [at, amp] of [[0, 1], [0.008, 0.7], [0.015, 0.85]]) {
      const i0 = Math.round(at * sr);
      for (let i = 0; i < len - i0; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; d[i0 + i] += ((seed >>> 0) / 4294967296 - 0.5) * amp * Math.exp(-i / (sr * (at ? 0.006 : 0.03))); }
    }
    bandpass(d, 1500, sr, 0.7);
    let pk = 0; for (const v of d) pk = Math.max(pk, Math.abs(v)); for (let i = 0; i < len; i++) d[i] *= 0.9 / pk;
    return b;
  }
  function fillSources() {
    const keep = srcSel.value;
    const opts = [["clap", "Clap"], ["file", fileBuf ? "File (loaded)" : "File\u2026"], ["mic", "Microphone"], ...AudioCore.sources().filter((n) => n !== "Roomverb").map((n) => ["bus:" + n, n])];
    srcSel.replaceChildren(...opts.map(([v, t]) => new Option(t, v)));
    if (opts.some(([v]) => v === keep)) srcSel.value = keep;
  }
  AudioCore.onSources(fillSources);
  function stop() {
    if (A && A.src) { try { A.src.stop && A.src.stop(); } catch {} try { A.src.disconnect(); } catch {} A.src = null; }
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    playing = false; playBtn.setAttribute("aria-pressed", "false"); playBtn.textContent = "Play";
  }
  async function play() {
    await audio();
    stop();
    const ctx = A.ctx, v = srcSel.value;
    if (v === "clap") {
      const s = ctx.createBufferSource(); s.buffer = clapBuffer(ctx); s.connect(A.input); s.start(); A.src = s;
      s.onended = () => { if (A.src === s) stop(); };
      playBtn.textContent = "Play"; return;
    }
    if (v === "file") { if (!fileBuf) { fileIn.click(); return; } const s = ctx.createBufferSource(); s.buffer = fileBuf; s.loop = true; s.connect(A.input); s.start(); A.src = s; }
    else if (v === "mic") {
      try { micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
      catch { say("Microphone access was blocked."); return; }
      const s = ctx.createMediaStreamSource(micStream); s.connect(A.input); A.src = s; say("Use headphones, or the speakers will feed back into the mic.");
    } else if (v.startsWith("bus:")) { const n = AudioCore.source(v.slice(4)); if (!n) return; n.connect(A.input); A.src = { disconnect: () => n.disconnect(A.input) }; }
    playing = true; playBtn.setAttribute("aria-pressed", "true"); playBtn.textContent = "Stop";
  }
  playBtn.addEventListener("click", () => (playing ? stop() : play()));
  srcSel.addEventListener("change", () => { if (srcSel.value === "file" && !fileBuf) fileIn.click(); else if (playing) play(); });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; if (!f) return;
    const ctx = (await audio()).ctx;
    try { fileBuf = await ctx.decodeAudioData(await f.arrayBuffer()); say(`Loaded ${f.name}`); } catch { say("Couldn't read that file."); return; }
    fillSources(); srcSel.value = "file"; play();
  });
  // play an impulse response directly: the room's own sound
  $("[data-rv-hear-ir]").addEventListener("click", async () => {
    await audio(); stop();
    const s = A.ctx.createBufferSource(); s.buffer = A.conv.buffer; s.connect(A.out); s.start();
  });

  // ---------- controls ----------
  const heightK = AudioCore.knob($("[data-rv-knob='height']"), (v) => { room.h = 1.8 * Math.pow(40 / 1.8, v / 100); $("[data-rv-height]").textContent = `${room.h.toFixed(1)} m`; rebuild(); });
  const mixK = AudioCore.knob($("[data-rv-knob='mix']"), (v) => { $("[data-rv-mix]").textContent = `${v}%`; setMix(); });
  const furnK = AudioCore.knob($("[data-rv-knob='furn']"), (v) => { if (room) room.furn = v; $("[data-rv-furn]").textContent = `${v}%`; if (room) rebuild(); });
  $("[data-rv-mix]").textContent = `${mixK.get()}%`;
  const hToKnob = (h) => (100 * Math.log(h / 1.8)) / Math.log(40 / 1.8);
  const matSel = { walls: $("[data-rv-mat='walls']"), floor: $("[data-rv-mat='floor']"), ceiling: $("[data-rv-mat='ceiling']") };
  Object.entries(matSel).forEach(([k, sel]) => {
    sel.replaceChildren(...Object.keys(MATERIALS).map((m) => new Option(m, m)));
    sel.addEventListener("change", () => { room[k] = sel.value; rebuild(); });
  });
  function loadRoom(name) {
    const r = ROOMS[name];
    room = { pts: r.pts.map((p) => p.slice()), h: r.h, walls: r.walls, floor: r.floor, ceiling: r.ceiling, furn: r.furn };
    const [cx, cy] = centroid(room.pts), xs = room.pts.map((p) => p[0]), ys = room.pts.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs);
    src = [cx - w * 0.22, cy]; lis = [cx + w * 0.22, cy];
    if (!inside(room.pts, ...src)) src = [cx, cy - 0.5];
    if (!inside(room.pts, ...lis)) lis = [cx, cy + 0.5];
    Object.entries(matSel).forEach(([k, sel]) => { sel.value = room[k]; });
    heightK.set(hToKnob(room.h));
    furnK.set(room.furn);
    $$("[data-rv-room]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.rvRoom === name)));
    fit = null;
    rebuild(true);
  }
  $$("[data-rv-room]").forEach((b) => b.addEventListener("click", () => loadRoom(b.dataset.rvRoom)));

  // ---------- floor plan ----------
  const plan = $("[data-rv-plan]"), pg = plan.getContext("2d");
  let fit = null, drag = null, hover = null;
  function view() {
    const W = plan.clientWidth, H = plan.clientHeight;
    if (!fit) {
      const xs = room.pts.map((p) => p[0]), ys = room.pts.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const s = Math.min((W - 60) / (x1 - x0), (H - 60) / (y1 - y0));
      fit = { s, ox: (W - (x1 - x0) * s) / 2 - x0 * s, oy: (H - (y1 - y0) * s) / 2 - y0 * s };
    }
    return fit;
  }
  const toPx = (p) => { const f = view(); return [p[0] * f.s + f.ox, p[1] * f.s + f.oy]; };
  const toM = (x, y) => { const f = view(); return [(x - f.ox) / f.s, (y - f.oy) / f.s]; };
  function drawPlan() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = plan.clientWidth, H = plan.clientHeight;
    plan.width = W * dpr; plan.height = H * dpr; pg.setTransform(dpr, 0, 0, dpr, 0, 0);
    pg.fillStyle = "#0b1220"; pg.fillRect(0, 0, W, H);
    const f = view();
    // metre grid (or 5 m for big rooms)
    const step = f.s < 12 ? 5 : 1;
    pg.strokeStyle = "rgba(120,170,255,0.08)"; pg.lineWidth = 1;
    const [mx0, my0] = toM(0, 0), [mx1, my1] = toM(W, H);
    for (let x = Math.floor(mx0 / step) * step; x <= mx1; x += step) { const [px] = toPx([x, 0]); pg.beginPath(); pg.moveTo(px, 0); pg.lineTo(px, H); pg.stroke(); }
    for (let y = Math.floor(my0 / step) * step; y <= my1; y += step) { const [, py] = toPx([0, y]); pg.beginPath(); pg.moveTo(0, py); pg.lineTo(W, py); pg.stroke(); }
    // room
    pg.beginPath(); room.pts.forEach((p, i) => { const [x, y] = toPx(p); i ? pg.lineTo(x, y) : pg.moveTo(x, y); }); pg.closePath();
    pg.fillStyle = "rgba(233,223,196,0.05)"; pg.fill();
    // echo paths: first order bright, second dimmer
    for (const im of lastPaths) {
      const o = im.seq.length;
      if (o === 0 || o > 2) continue;
      pg.strokeStyle = o === 1 ? "rgba(255,170,90,0.55)" : "rgba(120,190,255,0.22)"; pg.lineWidth = o === 1 ? 1.2 : 1;
      pg.beginPath(); im.path.forEach((p, i) => { const [x, y] = toPx(p); i ? pg.lineTo(x, y) : pg.moveTo(x, y); }); pg.stroke();
    }
    // direct path
    { const [a, b] = toPx(src), [c, d] = toPx(lis); pg.strokeStyle = "rgba(255,255,255,0.5)"; pg.setLineDash([4, 4]); pg.beginPath(); pg.moveTo(a, b); pg.lineTo(c, d); pg.stroke(); pg.setLineDash([]); }
    // walls
    pg.strokeStyle = "#efe6cd"; pg.lineWidth = 3; pg.lineJoin = "round";
    pg.beginPath(); room.pts.forEach((p, i) => { const [x, y] = toPx(p); i ? pg.lineTo(x, y) : pg.moveTo(x, y); }); pg.closePath(); pg.stroke();
    // wall lengths
    pg.fillStyle = "rgba(233,223,196,0.6)"; pg.font = "11px ui-monospace, monospace"; pg.textAlign = "center";
    let sa = 0; room.pts.forEach((p, i) => { const q = room.pts[(i + 1) % room.pts.length]; sa += p[0] * q[1] - q[0] * p[1]; });
    room.pts.forEach((p, i) => {
      const q = room.pts[(i + 1) % room.pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L * f.s < 40) return;
      const [x, y] = toPx([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      // outward normal from the polygon winding (works for inward corners too)
      let nx = (q[1] - p[1]) / L, ny = -(q[0] - p[0]) / L;
      if (sa < 0) { nx = -nx; ny = -ny; }
      const off = 12 + Math.abs(nx) * 20;
      pg.fillText(`${L.toFixed(1)} m`, x + nx * off, y + ny * off + 4);
    });
    // corners
    room.pts.forEach((p, i) => { const [x, y] = toPx(p); pg.fillStyle = hover && hover.kind === "pt" && hover.i === i ? "#ffd27a" : "#efe6cd"; pg.fillRect(x - 4, y - 4, 8, 8); });
    // speaker and listener
    const [sx, sy] = toPx(src); pg.fillStyle = "#ff8a3d"; pg.beginPath(); pg.arc(sx, sy, 8, 0, 2 * Math.PI); pg.fill();
    pg.fillStyle = "#1a0d04"; pg.beginPath(); pg.arc(sx, sy, 3.5, 0, 2 * Math.PI); pg.fill();
    const [lx, ly] = toPx(lis); pg.fillStyle = "#8fd3ff"; pg.beginPath(); pg.arc(lx, ly, 8, 0, 2 * Math.PI); pg.fill();
    pg.fillStyle = "#0b1220"; pg.fillRect(lx - 11, ly - 3, 4, 6); pg.fillRect(lx + 7, ly - 3, 4, 6);
    pg.fillStyle = "#8fd3ff"; pg.fillRect(lx - 11, ly - 2.5, 3, 5); pg.fillRect(lx + 8, ly - 2.5, 3, 5);
    pg.fillStyle = "rgba(233,223,196,0.7)"; pg.textAlign = "left"; pg.font = "11px ui-monospace, monospace";
    pg.fillText("Speaker", sx + 12, sy + 4); pg.fillText("Listener", lx + 14, ly + 4);
  }
  function pick(x, y) {
    const near = (p, r) => { const [px, py] = toPx(p); return Math.hypot(px - x, py - y) < r; };
    if (near(src, 12)) return { kind: "src" };
    if (near(lis, 12)) return { kind: "lis" };
    for (let i = 0; i < room.pts.length; i++) if (near(room.pts[i], 9)) return { kind: "pt", i };
    return null;
  }
  const pos = (e) => { const r = plan.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  plan.addEventListener("pointerdown", (e) => {
    const [x, y] = pos(e), hit = pick(x, y);
    if (!hit) return;
    if (e.button === 2 && hit.kind === "pt") { if (room.pts.length > 3) { room.pts.splice(hit.i, 1); keepInside(); rebuild(); } return; }
    plan.setPointerCapture(e.pointerId); drag = hit;
  });
  plan.addEventListener("pointermove", (e) => {
    const [x, y] = pos(e);
    if (!drag) { const h = pick(x, y); plan.style.cursor = h ? "grab" : "crosshair"; if ((h && h.i) !== (hover && hover.i) || (h && h.kind) !== (hover && hover.kind)) { hover = h; drawPlan(); } return; }
    const m = toM(x, y).map((v) => Math.round(v * 10) / 10);
    if (drag.kind === "pt") { room.pts[drag.i] = m; keepInside(); }
    else if (inside(room.pts, m[0], m[1])) { if (drag.kind === "src") src = m; else lis = m; }
    rebuild();
  });
  ["pointerup", "pointercancel"].forEach((t) => plan.addEventListener(t, () => { if (drag) { drag = null; fit = null; drawPlan(); } }));
  plan.addEventListener("contextmenu", (e) => e.preventDefault());
  // double-click a wall to add a corner there
  plan.addEventListener("dblclick", (e) => {
    const [x, y] = pos(e), m = toM(x, y);
    let best = -1, bd = 14;
    room.pts.forEach((p, i) => {
      const q = room.pts[(i + 1) % room.pts.length], [ax, ay] = toPx(p), [bx, by] = toPx(q);
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      const d = Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y);
      if (d < bd) { bd = d; best = i; }
    });
    if (best >= 0) { room.pts.splice(best + 1, 0, m.map((v) => Math.round(v * 10) / 10)); rebuild(); }
  });
  function keepInside() {
    const c = centroid(room.pts);
    if (!inside(room.pts, ...src)) src = c.slice();
    if (!inside(room.pts, ...lis)) lis = [c[0] + 0.5, c[1]];
  }
  new ResizeObserver(() => { fit = null; drawPlan(); }).observe(plan);

  // ---------- impulse response display ----------
  const irc = $("[data-rv-ir]"), ig = irc.getContext("2d");
  function drawIR(T) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = irc.clientWidth, H = irc.clientHeight;
    irc.width = W * dpr; irc.height = H * dpr; ig.setTransform(dpr, 0, 0, dpr, 0, 0);
    ig.fillStyle = "#0b1220"; ig.fillRect(0, 0, W, H);
    if (!irData) return;
    const d = irData[0], n = d.length, per = Math.max(1, Math.floor(n / W));
    for (let x = 0; x < W; x++) {
      let pk = 0; for (let i = x * per; i < Math.min(n, (x + 1) * per); i++) pk = Math.max(pk, Math.abs(d[i]));
      const db = Math.max(0, 1 + (20 * Math.log10(pk + 1e-9)) / 60), h = db * (H - 14);
      ig.fillStyle = x / W < 0.12 ? "#ffb070" : "#7fb8ff"; ig.fillRect(x, H - h, 1, h);
    }
    ig.fillStyle = "rgba(233,223,196,0.7)"; ig.font = "10px ui-monospace, monospace"; ig.textAlign = "left";
    ig.textAlign = "right"; ig.fillText(`${(n / irSr).toFixed(1)} s`, W - 4, H - 4); ig.textAlign = "left";
    ig.fillText(`Low ${T[1].toFixed(1)} s  Mid ${T[3].toFixed(1)} s  High ${T[5].toFixed(1)} s`, 6, 11);
  }

  fillSources();
  loadRoom("Living room");
});
