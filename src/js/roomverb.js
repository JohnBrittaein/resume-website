// Roomverb on /music/roomverb/: draw a room's floor plan, set its height and materials, place a
// speaker and a listener, and hear it. The acoustics are worked out in public/roomverb/rv-worker.js
// (image sources to two microphones, then a tail decaying at the room's reverberation time per
// band); while dragging, only the plan and its echo paths are redrawn, and the new impulse
// response replaces the old one with a crossfade when it arrives.
function initRoomverb(root, NAME = "Roomverb") {
  const base = root.dataset.roomverb;
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const status = $("[data-rv-status]");
  const say = (t) => { status.textContent = t; };
  // absorption around 500 Hz-1 kHz, for the live view (the worker has the full per-band tables)
  const ABSORB = { Concrete: 0.02, Brick: 0.035, Stone: 0.035, Tile: 0.015, Metal: 0.02, Plaster: 0.055, Drywall: 0.045, Wood: 0.085, Glass: 0.035, Carpet: 0.63, Curtains: 0.62, "Acoustic panels": 0.92 };
  const MATERIALS = ["Concrete", "Brick", "Stone", "Tile", "Metal", "Plaster", "Drywall", "Wood", "Glass", "Carpet", "Curtains", "Acoustic panels"];
  const rect = (w, d) => [[0, 0], [w, 0], [w, d], [0, d]];
  const ROOMS = {
    Studio: { pts: rect(5, 4), h: 3, walls: "Drywall", floor: "Carpet", ceiling: "Acoustic panels", furn: 30 },
    "Living room": { pts: rect(6, 4.5), h: 2.6, walls: "Plaster", floor: "Wood", ceiling: "Plaster", furn: 60 },
    Bathroom: { pts: rect(2.6, 2), h: 2.4, walls: "Tile", floor: "Tile", ceiling: "Plaster", furn: 12 },
    "L-shape": { pts: [[0, 0], [9, 0], [9, 4], [4, 4], [4, 9], [0, 9]], h: 3, walls: "Brick", floor: "Wood", ceiling: "Plaster", furn: 30 },
    "Metal tank": { pts: rect(8, 6), h: 5, walls: "Metal", floor: "Metal", ceiling: "Metal", furn: 0 },
    Hall: { pts: [[0, 0], [24, 0], [26, 7], [24, 16], [0, 16], [-2, 8]], h: 12, walls: "Wood", floor: "Wood", ceiling: "Plaster", furn: 50 },
    Cathedral: { pts: [[0, 6], [18, 6], [18, 0], [26, 0], [26, 6], [44, 6], [44, 14], [26, 14], [26, 20], [18, 20], [18, 14], [0, 14]], h: 24, walls: "Stone", floor: "Stone", ceiling: "Stone", furn: 15 },
    Corridor: { pts: rect(30, 2.2), h: 2.8, walls: "Concrete", floor: "Tile", ceiling: "Concrete", furn: 0 },
  };
  let room = null, src = null, lis = null, mic = "ortf";

  // ---------- geometry (for drawing; the worker does the full job) ----------
  const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a) / 2; };
  const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const centroid = (p) => { let x = 0, y = 0; p.forEach((q) => { x += q[0]; y += q[1]; }); return [x / p.length, y / p.length]; };
  function mirror(pt, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / L; return [2 * (a[0] + t * dx) - pt[0], 2 * (a[1] + t * dy) - pt[1]]; }
  function cross(p, q, a, b) {
    const rx = q[0] - p[0], ry = q[1] - p[1], sx = b[0] - a[0], sy = b[1] - a[1], den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12) return null;
    const t = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den, u = ((a[0] - p[0]) * ry - (a[1] - p[1]) * rx) / den;
    return t > 1e-7 && t < 1 - 1e-7 && u >= 0 && u <= 1 ? [p[0] + t * rx, p[1] + t * ry] : null;
  }
  // first and second order echo paths, quick enough to redraw while dragging
  function quickPaths() {
    const walls = room.pts.map((p, i) => [p, room.pts[(i + 1) % room.pts.length]]), out = [];
    const tracePath = (seq, imgs) => {
      const path = [lis]; let cur = lis;
      for (let k = seq.length - 1; k >= 0; k--) { const hit = cross(cur, imgs[k], walls[seq[k]][0], walls[seq[k]][1]); if (!hit) return null; path.push(hit); cur = hit; }
      path.push(src); return path.reverse();
    };
    walls.forEach((w, i) => {
      const i1 = mirror(src, w[0], w[1]), p1 = tracePath([i], [i1]);
      if (p1) out.push(p1);
      walls.forEach((w2, j) => { if (j === i) return; const p2 = tracePath([i, j], [i1, mirror(i1, w2[0], w2[1])]); if (p2) out.push(p2); });
    });
    return out;
  }

  // ---------- the worker and the audio ----------
  const worker = new Worker(base + "rv-worker.js");
  let reqId = 0, latest = null, busy = false, pending = false, paths = [];
  function request() {
    if (busy) { pending = true; return; }
    busy = true; pending = false;
    say("Working out the room\u2026");
    worker.postMessage({ room, src, lis, mic, sr: A ? A.ctx.sampleRate : 48000, id: ++reqId });
  }
  worker.onmessage = (e) => {
    busy = false;
    latest = e.data;
    applyIR(latest);
    showStats(latest);
    say("");
    if (pending) request();
  };
  let A = null;
  async function audio() {
    if (A) return A;
    const ctx = await AudioCore.wake();
    const input = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), out = ctx.createGain();
    // two convolvers, so a new room crossfades in instead of clicking
    const conv = [ctx.createConvolver(), ctx.createConvolver()], cg = [ctx.createGain(), ctx.createGain()];
    conv.forEach((c, i) => { c.normalize = true; input.connect(c); c.connect(cg[i]).connect(wet); cg[i].gain.value = i ? 0 : 1; });
    input.connect(dry).connect(out); wet.connect(out);
    A = { ctx, input, dry, wet, out, conv, cg, cur: 0, src: null };
    AudioCore.register(NAME, { out, in: input });
    A.meter = ctx.createAnalyser(); A.meter.fftSize = 512; input.connect(A.meter);
    setMix();
    if (latest && latest.sr === ctx.sampleRate) applyIR(latest); else request();
    return A;
  }
  function applyIR(r) {
    if (!A) return;
    const buf = A.ctx.createBuffer(2, r.L.length, A.ctx.sampleRate);
    buf.copyToChannel(r.L, 0); buf.copyToChannel(r.R, 1);
    const next = 1 - A.cur, t = A.ctx.currentTime;
    A.conv[next].buffer = buf;
    A.cg[next].gain.cancelScheduledValues(t); A.cg[next].gain.setValueAtTime(A.cg[next].gain.value, t); A.cg[next].gain.linearRampToValueAtTime(1, t + 0.25);
    A.cg[A.cur].gain.cancelScheduledValues(t); A.cg[A.cur].gain.setValueAtTime(A.cg[A.cur].gain.value, t); A.cg[A.cur].gain.linearRampToValueAtTime(0, t + 0.25);
    A.cur = next;
  }
  function setMix() {
    if (!A) return;
    const m = mixK.get() / 100, t = A.ctx.currentTime;
    A.dry.gain.setTargetAtTime(Math.cos((m * Math.PI) / 2), t, 0.02);
    A.wet.gain.setTargetAtTime(Math.sin((m * Math.PI) / 2) * 1.2, t, 0.02);
  }
  function showStats(r) {
    const V = area(room.pts) * room.h;
    $("[data-rv-rt]").textContent = `${r.T[3].toFixed(2)} s`;
    $("[data-rv-vol]").textContent = `${V < 1000 ? V.toFixed(0) : (V / 1000).toFixed(1) + "k"} m\u00b3`;
    drawPlan(); drawIR();
  }
  function showDirect() { $("[data-rv-echo]").textContent = `${(Math.hypot(src[0] - lis[0], src[1] - lis[1]) / 0.343).toFixed(0)} ms`; }

  // ---------- sources ----------
  const srcSel = $("[data-rv-source]"), playBtn = $("[data-rv-play]"), fileIn = $("[data-rv-file]");
  const DEMOS = { cello: ["Cello", "cello-original.mp3"], piano: ["Piano", "piano-original.mp3"], throat: ["Throat singing", "throat-singing-original.m4a"] };
  const demoBase = root.dataset.rvAudio;
  const bufs = {};
  let micStream = null, playing = false;
  function clapBuffer(ctx) {
    const sr = ctx.sampleRate, len = Math.round(sr * 0.2), b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0);
    let seed = 99, y1 = 0, y2 = 0;
    for (const [at, amp, dec] of [[0, 1, 0.004], [0.007, 0.8, 0.004], [0.013, 0.9, 0.025]]) {
      const i0 = Math.round(at * sr);
      for (let i = 0; i < len - i0; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; d[i0 + i] += ((seed >>> 0) / 4294967296 - 0.5) * amp * Math.exp(-i / (sr * dec)); }
    }
    // a hand clap's body: a band around 1.2 kHz
    const w = (2 * Math.PI * 1200) / sr, al = Math.sin(w) / 1.2, c = Math.cos(w);
    let x1 = 0, x2 = 0;
    for (let i = 0; i < len; i++) { const v = (al * d[i] - al * x2 + 2 * c * y1 - (1 - al) * y2) / (1 + al); x2 = x1; x1 = d[i]; y2 = y1; y1 = v; d[i] = v; }
    let pk = 0; for (const v of d) pk = Math.max(pk, Math.abs(v)); for (let i = 0; i < len; i++) d[i] *= 0.9 / pk;
    return b;
  }
  function fillSources() {
    const keep = srcSel.value || "cello";
    const opts = [["clap", "Clap"], ...Object.entries(DEMOS).map(([k, [n]]) => [k, n]), ["file", bufs.file ? "File (loaded)" : "File\u2026"], ["mic", "Microphone"]];
    srcSel.replaceChildren(...opts.map(([v, t]) => new Option(t, v)));
    srcSel.value = opts.some(([v]) => v === keep) ? keep : "cello";
  }
  function stop() {
    if (A && A.src) { try { if (A.src.stop) A.src.stop(); } catch {} try { A.src.disconnect(); } catch {} A.src = null; }
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    playing = false; playBtn.setAttribute("aria-pressed", "false"); playBtn.textContent = "Play";
  }
  async function loadDemo(k) {
    if (bufs[k]) return bufs[k];
    const r = await fetch(demoBase + DEMOS[k][1]);
    bufs[k] = await A.ctx.decodeAudioData(await r.arrayBuffer());
    return bufs[k];
  }
  async function play() {
    await audio();
    stop();
    const ctx = A.ctx, v = srcSel.value;
    let node = null;
    if (v === "clap") { const s = ctx.createBufferSource(); s.buffer = clapBuffer(ctx); s.connect(A.input); s.start(); A.src = s; return; }
    if (DEMOS[v]) { const s = ctx.createBufferSource(); s.buffer = await loadDemo(v); s.loop = true; node = s; }
    else if (v === "file") { if (!bufs.file) { fileIn.click(); return; } const s = ctx.createBufferSource(); s.buffer = bufs.file; s.loop = true; node = s; }
    else if (v === "mic") {
      try { micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
      catch { say("Microphone access was blocked."); return; }
      node = ctx.createMediaStreamSource(micStream); say("Use headphones, or the speakers will feed back into the mic.");
    }
    if (node) { node.connect(A.input); if (node.start) node.start(); A.src = node; }
    playing = true; playBtn.setAttribute("aria-pressed", "true"); playBtn.textContent = "Stop";
  }
  playBtn.addEventListener("click", () => (playing ? stop() : play()));
  srcSel.addEventListener("change", () => { if (srcSel.value === "file" && !bufs.file) fileIn.click(); else if (playing || srcSel.value === "clap") play(); });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; if (!f) return;
    await audio();
    try { bufs.file = await A.ctx.decodeAudioData(await f.arrayBuffer()); say(`Loaded ${f.name}`); } catch { say("Couldn't read that file."); return; }
    fillSources(); srcSel.value = "file"; play();
  });
  $("[data-rv-hear-ir]").addEventListener("click", async () => {
    await audio(); stop();
    const b = A.conv[A.cur].buffer;
    if (b) { const s = A.ctx.createBufferSource(); s.buffer = b; s.connect(A.out); s.start(); }
  });

  // ---------- controls ----------
  const hToKnob = (h) => (100 * Math.log(h / 1.8)) / Math.log(40 / 1.8);
  let soonT = 0;
  const soon = () => { clearTimeout(soonT); soonT = setTimeout(request, 180); };
  const heightK = AudioCore.knob($("[data-rv-knob='height']"), (v) => { room.h = 1.8 * Math.pow(40 / 1.8, v / 100); $("[data-rv-height]").textContent = `${room.h.toFixed(1)} m`; soon(); });
  const furnK = AudioCore.knob($("[data-rv-knob='furn']"), (v) => { if (!room) return; room.furn = v; $("[data-rv-furn]").textContent = `${v}%`; soon(); });
  const mixK = AudioCore.knob($("[data-rv-knob='mix']"), (v) => { $("[data-rv-mix]").textContent = `${v}%`; setMix(); });
  $("[data-rv-mix]").textContent = `${mixK.get()}%`;
  const matSel = { walls: $("[data-rv-mat='walls']"), floor: $("[data-rv-mat='floor']"), ceiling: $("[data-rv-mat='ceiling']") };
  Object.entries(matSel).forEach(([k, sel]) => {
    sel.replaceChildren(...MATERIALS.map((m) => new Option(m, m)));
    sel.addEventListener("change", () => { room[k] = sel.value; drawPlan(); request(); });
  });
  var micSel = $("[data-rv-mic]");
  micSel.addEventListener("change", () => { mic = micSel.value; drawPlan(); request(); });
  // ---------- presets: the built-in rooms and your own (saved in this browser, or as a file) ----------
  function loadRoom(name) {
    const r = ROOMS[name];
    const [cx, cy] = centroid(r.pts), xs = r.pts.map((p) => p[0]), w = Math.max(...xs) - Math.min(...xs);
    let s = [+(cx - w * 0.22).toFixed(1), +(cy - 0.3).toFixed(1)], l = [+(cx + w * 0.22).toFixed(1), +(cy + 0.2).toFixed(1)];
    if (!inside(r.pts, ...s)) s = [cx, cy - 0.5];
    if (!inside(r.pts, ...l)) l = [cx, cy + 0.5];
    applyPreset({ room: { pts: r.pts, h: r.h, walls: r.walls, floor: r.floor, ceiling: r.ceiling, furn: r.furn }, src: s, lis: l });
  }
  function applyPreset(p) {
    const r = p.room;
    room = { pts: r.pts.map((q) => q.slice()), h: r.h, walls: r.walls, floor: r.floor, ceiling: r.ceiling, furn: r.furn ?? 30 };
    src = p.src.slice(); lis = p.lis.slice();
    if (p.mic) { mic = p.mic; micSel.value = mic; }
    if (p.mix !== undefined) mixK.set(p.mix);
    Object.entries(matSel).forEach(([k, sel]) => { sel.value = room[k]; });
    heightK.set(hToKnob(room.h)); furnK.set(room.furn);
    clearTimeout(soonT);
    fit = null; paths = quickPaths(); showDirect(); drawPlan();
    request();
  }
  const presetSel = $("[data-rv-preset]"), importIn = $("[data-rv-import]");
  let mine = [];
  try { mine = JSON.parse(localStorage.getItem("roomverb-presets") || "[]"); } catch {}
  const snapshot = (name) => ({ name, room: { ...room, pts: room.pts.map((q) => q.slice()) }, src: src.slice(), lis: lis.slice(), mic, mix: mixK.get() });
  function fillPresets(value) {
    const og = (label, opts) => { const g = document.createElement("optgroup"); g.label = label; g.append(...opts); return g; };
    presetSel.replaceChildren(
      og("Rooms", Object.keys(ROOMS).map((n) => new Option(n, "b:" + n))),
      ...(mine.length ? [og("Yours", mine.map((p) => new Option(p.name, "u:" + p.name)))] : []),
      og("\u2014", [new Option("Save preset\u2026", "save"), new Option("Export\u2026", "export"), new Option("Import\u2026", "import"), ...(value && value.startsWith("u:") ? [new Option(`Delete ${value.slice(2)}`, "delete")] : [])]),
    );
    presetSel.value = value;
    presetSel.dataset.current = value;
  }
  const storeMine = () => localStorage.setItem("roomverb-presets", JSON.stringify(mine));
  presetSel.addEventListener("change", () => {
    const v = presetSel.value, cur = presetSel.dataset.current || "b:Living room";
    if (v.startsWith("b:")) { loadRoom(v.slice(2)); fillPresets(v); return; }
    if (v.startsWith("u:")) { const p = mine.find((x) => x.name === v.slice(2)); if (p) applyPreset(p); fillPresets(v); return; }
    presetSel.value = cur;
    if (v === "save") {
      const name = (prompt("Preset name", cur.startsWith("u:") ? cur.slice(2) : "") || "").trim();
      if (!name) return;
      const at = mine.findIndex((x) => x.name === name), p = snapshot(name);
      if (at >= 0) mine[at] = p; else mine.push(p);
      storeMine(); fillPresets("u:" + name); say(`Saved ${name}`);
    } else if (v === "export") {
      const name = cur.slice(2), p = snapshot(name);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ roomverb: 1, ...p }, null, 1)], { type: "application/json" }));
      a.download = `${name}.room.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } else if (v === "import") importIn.click();
    else if (v === "delete" && cur.startsWith("u:")) {
      if (!confirm(`Delete the preset "${cur.slice(2)}"?`)) return;
      mine = mine.filter((x) => x.name !== cur.slice(2)); storeMine(); fillPresets("b:Living room"); loadRoom("Living room");
    }
  });
  importIn.addEventListener("change", async () => {
    const f = importIn.files[0]; importIn.value = "";
    if (!f) return;
    try {
      const p = JSON.parse(await f.text());
      if (!p.room || !Array.isArray(p.room.pts) || p.room.pts.length < 3 || !p.src || !p.lis) throw new Error();
      p.name = (p.name || f.name.replace(/\.room\.json$|\.json$/i, "")).slice(0, 40);
      const at = mine.findIndex((x) => x.name === p.name);
      if (at >= 0) mine[at] = p; else mine.push(p);
      storeMine(); applyPreset(p); fillPresets("u:" + p.name); say(`Imported ${p.name}`);
    } catch { say("That file isn't a Roomverb preset."); }
  });

  // ---------- floor plan ----------
  const plan = $("[data-rv-plan]"), pg = plan.getContext("2d");
  var fit = null;
  let drag = null, hover = null;
  function view() {
    const W = plan.clientWidth, H = plan.clientHeight;
    if (!fit) {
      const xs = room.pts.map((p) => p[0]), ys = room.pts.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const s = Math.min((W - 80) / (x1 - x0), (H - 70) / (y1 - y0));
      fit = { s, ox: (W - (x1 - x0) * s) / 2 - x0 * s, oy: (H - (y1 - y0) * s) / 2 - y0 * s };
    }
    return fit;
  }
  const toPx = (p) => { const f = view(); return [p[0] * f.s + f.ox, p[1] * f.s + f.oy]; };
  const toM = (x, y) => { const f = view(); return [(x - f.ox) / f.s, (y - f.oy) / f.s]; };
  function drawPlan() {
    if (!room) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = plan.clientWidth, H = plan.clientHeight;
    if (plan.width !== Math.round(W * dpr) || plan.height !== Math.round(H * dpr)) { plan.width = Math.round(W * dpr); plan.height = Math.round(H * dpr); }
    pg.setTransform(dpr, 0, 0, dpr, 0, 0);
    pg.fillStyle = "#0b1220"; pg.fillRect(0, 0, W, H);
    const f = view(), step = f.s < 12 ? 5 : 1;
    pg.strokeStyle = "rgba(120,170,255,0.08)"; pg.lineWidth = 1;
    const [mx0, my0] = toM(0, 0), [mx1, my1] = toM(W, H);
    pg.beginPath();
    for (let x = Math.floor(mx0 / step) * step; x <= mx1; x += step) { const [px] = toPx([x, 0]); pg.moveTo(px, 0); pg.lineTo(px, H); }
    for (let y = Math.floor(my0 / step) * step; y <= my1; y += step) { const [, py] = toPx([0, y]); pg.moveTo(0, py); pg.lineTo(W, py); }
    pg.stroke();
    const poly = () => { pg.beginPath(); room.pts.forEach((p, i) => { const [x, y] = toPx(p); if (i) pg.lineTo(x, y); else pg.moveTo(x, y); }); pg.closePath(); };
    poly(); pg.fillStyle = "rgba(233,223,196,0.05)"; pg.fill();
    // echo paths: single bounces orange, double bounces blue
    for (const p of paths) {
      const o = p.length - 2;
      pg.strokeStyle = o === 1 ? "rgba(255,170,90,0.6)" : "rgba(120,190,255,0.2)"; pg.lineWidth = o === 1 ? 1.2 : 1;
      pg.beginPath(); p.forEach((q, i) => { const [x, y] = toPx(q); if (i) pg.lineTo(x, y); else pg.moveTo(x, y); }); pg.stroke();
    }
    { const [a, b] = toPx(src), [c, d] = toPx(lis); pg.strokeStyle = "rgba(255,255,255,0.5)"; pg.setLineDash([4, 4]); pg.beginPath(); pg.moveTo(a, b); pg.lineTo(c, d); pg.stroke(); pg.setLineDash([]); }
    pg.lineWidth = 3; pg.lineJoin = "round"; pg.strokeStyle = room.walls === "Metal" ? "#b9c4d3" : "#efe6cd"; poly(); pg.stroke();
    // wall lengths, outside each wall
    let sa = 0; room.pts.forEach((p, i) => { const q = room.pts[(i + 1) % room.pts.length]; sa += p[0] * q[1] - q[0] * p[1]; });
    pg.fillStyle = "rgba(233,223,196,0.6)"; pg.font = "11px ui-monospace, monospace"; pg.textAlign = "center";
    room.pts.forEach((p, i) => {
      const q = room.pts[(i + 1) % room.pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L * f.s < 40) return;
      const [x, y] = toPx([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      let nx = (q[1] - p[1]) / L, ny = -(q[0] - p[0]) / L; if (sa < 0) { nx = -nx; ny = -ny; }
      const off = 12 + Math.abs(nx) * 20;
      pg.fillText(`${L.toFixed(1)} m`, x + nx * off, y + ny * off + 4);
    });
    room.pts.forEach((p, i) => { const [x, y] = toPx(p); pg.fillStyle = hover && hover.kind === "pt" && hover.i === i ? "#ffd27a" : "#efe6cd"; pg.fillRect(x - 4, y - 4, 8, 8); });
    const [sx, sy] = toPx(src); pg.fillStyle = "#ff8a3d"; pg.beginPath(); pg.arc(sx, sy, 8, 0, 2 * Math.PI); pg.fill();
    pg.fillStyle = "#1a0d04"; pg.beginPath(); pg.arc(sx, sy, 3.5, 0, 2 * Math.PI); pg.fill();
    // the two microphones and where they point (they face the speaker)
    const [lx, ly] = toPx(lis), facing = Math.atan2(src[1] - lis[1], src[0] - lis[0]);
    pg.fillStyle = "rgba(143,211,255,0.18)"; pg.beginPath(); pg.arc(lx, ly, 13, 0, 2 * Math.PI); pg.fill();
    const spacing = mic === "ab" ? 0.6 : 0.17, ang = mic === "ab" ? 0 : (55 * Math.PI) / 180, left = [Math.sin(facing), -Math.cos(facing)];
    [[1, -ang], [-1, ang]].forEach(([sgn, da]) => {
      const mpx = Math.max(5, (spacing / 2) * f.s), x = lx + left[0] * mpx * sgn, y = ly + left[1] * mpx * sgn, ax = facing + da;
      pg.strokeStyle = "#8fd3ff"; pg.lineWidth = 2; pg.beginPath(); pg.moveTo(x, y); pg.lineTo(x + Math.cos(ax) * 12, y + Math.sin(ax) * 12); pg.stroke();
      pg.fillStyle = "#8fd3ff"; pg.beginPath(); pg.arc(x, y, 3.5, 0, 2 * Math.PI); pg.fill();
    });
    pg.fillStyle = "rgba(233,223,196,0.7)"; pg.textAlign = "left"; pg.font = "11px ui-monospace, monospace";
    pg.fillText("Speaker", sx + 12, sy + 4); pg.fillText("Mics", lx + 16, ly + 16);
  }
  function pick(x, y) {
    const near = (p, r) => { const [px, py] = toPx(p); return Math.hypot(px - x, py - y) < r; };
    if (near(src, 12)) return { kind: "src" };
    if (near(lis, 14)) return { kind: "lis" };
    for (let i = 0; i < room.pts.length; i++) if (near(room.pts[i], 9)) return { kind: "pt", i };
    return null;
  }
  const pos = (e) => { const r = plan.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let raf = 0;
  const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paths = quickPaths(); showDirect(); drawPlan(); }); };
  plan.addEventListener("pointerdown", (e) => {
    const [x, y] = pos(e), hit = pick(x, y);
    if (!hit) return;
    if (e.button === 2 && hit.kind === "pt") { if (room.pts.length > 3) { room.pts.splice(hit.i, 1); keepInside(); redraw(); request(); } return; }
    plan.setPointerCapture(e.pointerId); drag = hit;
  });
  plan.addEventListener("pointermove", (e) => {
    const [x, y] = pos(e);
    if (!drag) { const h = pick(x, y); plan.style.cursor = h ? "grab" : "crosshair"; if ((h && h.i) !== (hover && hover.i) || (h && h.kind) !== (hover && hover.kind)) { hover = h; drawPlan(); } return; }
    const m = toM(x, y).map((v) => Math.round(v * 10) / 10);
    if (drag.kind === "pt") { room.pts[drag.i] = m; keepInside(); }
    else if (inside(room.pts, m[0], m[1])) { if (drag.kind === "src") src = m; else lis = m; }
    redraw();
  });
  ["pointerup", "pointercancel"].forEach((t) => plan.addEventListener(t, () => { if (drag) { drag = null; fit = null; redraw(); request(); } }));
  plan.addEventListener("contextmenu", (e) => e.preventDefault());
  plan.addEventListener("dblclick", (e) => {
    const [x, y] = pos(e), m = toM(x, y);
    let best = -1, bd = 14;
    room.pts.forEach((p, i) => {
      const q = room.pts[(i + 1) % room.pts.length], [ax, ay] = toPx(p), [bx, by] = toPx(q);
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      const d = Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y);
      if (d < bd) { bd = d; best = i; }
    });
    if (best >= 0) { room.pts.splice(best + 1, 0, m.map((v) => Math.round(v * 10) / 10)); redraw(); request(); }
  });
  function keepInside() {
    const c = centroid(room.pts);
    if (!inside(room.pts, ...src)) src = c.slice();
    if (!inside(room.pts, ...lis)) lis = [c[0] + 0.5, c[1]];
  }
  new ResizeObserver(() => { fit = null; drawPlan(); drawIR(); }).observe(plan);

  // ---------- live: the sound moving through the room ----------
  // Whatever goes into Roomverb sends particles out of the speaker in every direction, more for louder sound.
  // Each one flies straight, bounces off the walls at the mirror angle and loses energy there (the wall material);
  // the floor and ceiling take energy as it goes (about one bounce off one of them per ceiling height travelled).
  // Slowed down so it takes about 1.2 s to cross the room.
  const liveBtn = $("[data-rv-live]");
  let live = true, parts = [], micGlow = 0, lastT = performance.now();
  const td = new Float32Array(512);
  liveBtn.addEventListener("click", () => { live = !live; liveBtn.setAttribute("aria-pressed", String(live)); if (!live) { parts = []; drawPlan(); } });
  function speedNow() { const xs = room.pts.map((p) => p[0]), ys = room.pts.map((p) => p[1]); return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 1.2; }
  function spawn(n) {
    for (let i = 0; i < n && parts.length < 1800; i++) {
      const a = Math.random() * 2 * Math.PI;
      parts.push({ x: src[0], y: src[1], dx: Math.cos(a), dy: Math.sin(a), e: 1, b: 0, px: src[0], py: src[1] });
    }
  }
  function stepParts(dt) {
    const v = speedNow(), walls = room.pts.map((p, i) => [p, room.pts[(i + 1) % room.pts.length]]);
    const aw = ABSORB[room.walls] ?? 0.05, afc = ((ABSORB[room.floor] ?? 0.05) + (ABSORB[room.ceiling] ?? 0.05)) / 2;
    const furn = (room.furn / 100) * 0.35;
    let near = 0;
    for (const p of parts) {
      p.px = p.x; p.py = p.y;
      let left = v * dt, guard = 0;
      while (left > 1e-6 && guard++ < 4) {
        const qx = p.x + p.dx * left, qy = p.y + p.dy * left;
        let best = null, bt = 1;
        for (const [a, b] of walls) {
          const sx = b[0] - a[0], sy = b[1] - a[1], den = (qx - p.x) * sy - (qy - p.y) * sx;
          if (Math.abs(den) < 1e-12) continue;
          const t = ((a[0] - p.x) * sy - (a[1] - p.y) * sx) / den, u = ((a[0] - p.x) * (qy - p.y) - (a[1] - p.y) * (qx - p.x)) / den;
          if (t > 1e-6 && t < bt && u >= 0 && u <= 1) { bt = t; best = [sx, sy]; }
        }
        if (!best) { p.x = qx; p.y = qy; break; }
        p.x += p.dx * left * bt; p.y += p.dy * left * bt; left *= 1 - bt;
        const L = Math.hypot(best[0], best[1]), nx = -best[1] / L, ny = best[0] / L, dot = p.dx * nx + p.dy * ny;
        p.dx -= 2 * dot * nx; p.dy -= 2 * dot * ny;
        p.x += p.dx * 1e-4; p.y += p.dy * 1e-4;
        p.e *= 1 - aw; p.b++;
      }
      // floor and ceiling, furniture, and air along the way
      p.e *= Math.pow(1 - afc, (v * dt) / room.h) * Math.pow(1 - furn, (v * dt) / Math.max(2, room.h * 2));
      if (Math.hypot(p.x - lis[0], p.y - lis[1]) < 0.35 + 0.02 * v * dt) near += p.e;
    }
    parts = parts.filter((p) => p.e > 0.015 && inside(room.pts, p.x, p.y));
    micGlow = Math.min(1, micGlow * 0.85 + near * 0.08);
  }
  function drawParts() {
    const f = view();
    pg.lineCap = "round";
    for (const p of parts) {
      const [x0, y0] = toPx([p.px, p.py]), [x1, y1] = toPx([p.x, p.y]), a = Math.min(1, Math.sqrt(p.e));
      pg.strokeStyle = p.b === 0 ? `rgba(255,255,255,${a})` : p.b === 1 ? `rgba(255,170,90,${a})` : `rgba(120,190,255,${a * 0.85})`;
      pg.lineWidth = 1.5 + a; pg.beginPath(); pg.moveTo(x0, y0); pg.lineTo(x1, y1); pg.stroke();
    }
    if (micGlow > 0.02) { const [lx, ly] = toPx(lis); pg.fillStyle = `rgba(143,211,255,${micGlow * 0.6})`; pg.beginPath(); pg.arc(lx, ly, 14 + 10 * micGlow, 0, 2 * Math.PI); pg.fill(); }
    pg.fillStyle = "rgba(233,223,196,0.55)"; pg.font = "10px ui-monospace, monospace"; pg.textAlign = "right";
    pg.fillText(`sound slowed \u00d7${Math.round(343 / speedNow())}`, plan.clientWidth - 8, plan.clientHeight - 8);
  }
  (function liveLoop(now) {
    requestAnimationFrame(liveLoop);
    const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    if (!live || !room || AudioCore.idle(root)) return;
    if (A && A.meter) {
      A.meter.getFloatTimeDomainData(td);
      let s = 0; for (const x of td) s += x * x;
      const rms = Math.sqrt(s / td.length);
      if (rms > 0.003) spawn(Math.round(Math.min(60, rms * 400)));
    }
    if (!parts.length && micGlow < 0.02) return;
    stepParts(dt);
    drawPlan(); drawParts();
  })(lastT);

  // ---------- impulse response display: left channel up, right channel down ----------
  const irc = $("[data-rv-ir]"), ig = irc.getContext("2d");
  function drawIR() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = irc.clientWidth, H = irc.clientHeight;
    irc.width = Math.round(W * dpr); irc.height = Math.round(H * dpr); ig.setTransform(dpr, 0, 0, dpr, 0, 0);
    ig.fillStyle = "#0b1220"; ig.fillRect(0, 0, W, H);
    if (!latest) return;
    const sr = latest.sr || 48000, n = latest.L.length, per = Math.max(1, Math.floor(n / W)), mixX = (latest.tMix * sr) / per;
    [latest.L, latest.R].forEach((d, c) => {
      for (let x = 0; x < W; x++) {
        let pk = 0; for (let i = x * per; i < Math.min(n, (x + 1) * per); i++) pk = Math.max(pk, Math.abs(d[i]));
        const h = Math.max(0, 1 + (20 * Math.log10(pk + 1e-9)) / 60) * (H / 2 - 9);
        ig.fillStyle = x < mixX ? "#ffb070" : "#7fb8ff";
        if (c === 0) ig.fillRect(x, H / 2 - h, 1, h); else ig.fillRect(x, H / 2, 1, h);
      }
    });
    ig.fillStyle = "rgba(233,223,196,0.7)"; ig.font = "10px ui-monospace, monospace"; ig.textAlign = "left";
    ig.fillText(`Low ${latest.T[1].toFixed(1)} s  Mid ${latest.T[3].toFixed(1)} s  High ${latest.T[6].toFixed(1)} s`, 6, 11);
    ig.textAlign = "left"; ig.fillText(`${(n / sr).toFixed(1)} s`, 6, H - 5);
  }

  root.addEventListener("ac-open", () => audio());
  fillSources();
  fillPresets("b:Living room");
  loadRoom("Living room");
}
AudioCore.defineType("Roomverb", initRoomverb);
document.querySelectorAll("[data-roomverb]").forEach((r) => initRoomverb(r));
