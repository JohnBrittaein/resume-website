// Roomverb on /music/roomverb/: draw a room's floor plan, set its height and materials, place a
// speaker and a listener, and hear it. The acoustics are worked out in public/roomverb/rv-worker.js
// (image sources to two microphones, then a tail decaying at the room's reverberation time per
// band); while dragging, only the plan and its echo paths are redrawn, and the new impulse
// response replaces the old one with a crossfade when it arrives.
// Tools on the plan: move things, add walls (pull a corner out of a wall), draw objects, paint materials
// onto single walls, the floor or objects. Speakers: one, or a left and right pair; mics: a pair at the
// listener, or a left and right mic placed anywhere. Undo steps back through all of it.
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
    Studio: { pts: rect(5, 4), h: 3, walls: "Drywall", wallMats: ["Acoustic panels", null, "Acoustic panels", null], floor: "Carpet", ceiling: "Acoustic panels", furn: 30 },
    "Living room": { pts: rect(6, 4.5), h: 2.6, walls: "Plaster", wallMats: [null, "Glass", null, null], floor: "Wood", ceiling: "Plaster", furn: 40, objects: [{ pts: [[0.4, 3.4], [2.6, 3.4], [2.6, 4.2], [0.4, 4.2]], h: 0.85, mat: "Curtains" }, { pts: [[3.6, 1.2], [4.8, 1.2], [4.8, 2], [3.6, 2]], h: 0.75, mat: "Wood" }] },
    Bathroom: { pts: rect(2.6, 2), h: 2.4, walls: "Tile", floor: "Tile", ceiling: "Plaster", furn: 12 },
    "L-shape": { pts: [[0, 0], [9, 0], [9, 4], [4, 4], [4, 9], [0, 9]], h: 3, walls: "Brick", floor: "Wood", ceiling: "Plaster", furn: 30 },
    "Metal tank": { pts: rect(8, 6), h: 5, walls: "Metal", floor: "Metal", ceiling: "Metal", furn: 0 },
    Hall: { pts: [[0, 0], [24, 0], [26, 7], [24, 16], [0, 16], [-2, 8]], h: 12, walls: "Wood", floor: "Wood", ceiling: "Plaster", furn: 50 },
    Cathedral: { pts: [[0, 6], [18, 6], [18, 0], [26, 0], [26, 6], [44, 6], [44, 14], [26, 14], [26, 20], [18, 20], [18, 14], [0, 14]], h: 24, walls: "Stone", floor: "Stone", ceiling: "Stone", furn: 15, objects: [6, 12, 32, 38].flatMap((x) => [7.6, 11.4].map((y) => ({ pts: [[x - 0.6, y - 0.6], [x + 0.6, y - 0.6], [x + 0.6, y + 0.6], [x - 0.6, y + 0.6]], h: 24, mat: "Stone" }))) },
    Corridor: { pts: rect(30, 2.2), h: 2.8, walls: "Concrete", floor: "Tile", ceiling: "Concrete", furn: 0 },
  };
  let room = null, src = null, lis = null, mic = "binaural";
  let spk = "mono", srcL = null, srcR = null, micL = null, micR = null, tool = "move", sel = null, paint = "Wood";
  const speakers = () => (spk === "stereo" ? [srcL, srcR] : [src]);
  const ears = () => (mic === "split" ? [micL, micR] : [lis]);
  const mid = (a) => [a.reduce((t, p) => t + p[0], 0) / a.length, a.reduce((t, p) => t + p[1], 0) / a.length];
  const wallMat = (i) => (room.wallMats && room.wallMats[i]) || room.walls;
  // a left and right pair d apart at c, as seen facing the angle 'face'
  const pairAt = (c, face, d) => { const l = [Math.sin(face), -Math.cos(face)]; return [[+(c[0] + (l[0] * d) / 2).toFixed(1), +(c[1] + (l[1] * d) / 2).toFixed(1)], [+(c[0] - (l[0] * d) / 2).toFixed(1), +(c[1] - (l[1] * d) / 2).toFixed(1)]]; };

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
    const walls = room.pts.map((p, i) => [p, room.pts[(i + 1) % room.pts.length]]), out = [], to = mid(ears()), two = spk === "stereo";
    for (const S of speakers()) {
      const tracePath = (seq, imgs) => {
        const path = [to]; let cur = to;
        for (let k = seq.length - 1; k >= 0; k--) { const hit = cross(cur, imgs[k], walls[seq[k]][0], walls[seq[k]][1]); if (!hit) return null; path.push(hit); cur = hit; }
        path.push(S); return path.reverse();
      };
      walls.forEach((w, i) => {
        const i1 = mirror(S, w[0], w[1]), p1 = tracePath([i], [i1]);
        if (p1) out.push(p1);
        if (!two) walls.forEach((w2, j) => { if (j === i) return; const p2 = tracePath([i, j], [i1, mirror(i1, w2[0], w2[1])]); if (p2) out.push(p2); });
      });
    }
    return out;
  }

  // ---------- the worker and the audio ----------
  const worker = new Worker(base + "rv-worker.js");
  // a full response when something is set or let go; while something is dragged, drafts of the early reflections
  // (they are what moving a speaker, a mic or a wall changes), so the room answers as it moves
  let reqId = 0, latest = null, busy = false, pending = null, paths = [], lastDraft = 0;
  function request(draft = false) {
    if (draft && (!latest || !A)) return;
    if (busy) { pending = pending === "full" || !draft ? "full" : "draft"; return; }
    busy = true; pending = null;
    if (!draft) say("Working out the room\u2026");
    worker.postMessage({ room, src, lis, mic, spk, srcL, srcR, micL, micR, sr: A ? A.ctx.sampleRate : 48000, id: ++reqId, draft, tMixFix: draft ? latest.tMix : 0, scale: draft ? latest.scale : 1 });
  }
  const draftNow = () => { const now = performance.now(); if (now - lastDraft < 40) return; lastDraft = now; request(true); };
  worker.onmessage = (e) => {
    // the low end as waves comes a moment after the full response, for the same request
    if (e.data.refined) { if (e.data.id === reqId && !drag) { latest = e.data; applyIR(latest); showStats(latest); } return; }
    busy = false;
    if (e.data.draft) { if (drag) applyIR(e.data); }
    else { latest = e.data; applyIR(latest); showStats(latest); say(""); }
    if (pending) request(pending === "draft");
  };
  let A = null;
  async function audio() {
    if (A) return A;
    const ctx = await AudioCore.wake();
    const input = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), out = ctx.createGain();
    // the early reflections and the late tail in convolvers of their own, two of each, so a new one crossfades in
    // instead of clicking; the worker has already scaled them (normalize off) so together they are the one response
    const pair = () => ({ conv: [ctx.createConvolver(), ctx.createConvolver()], cg: [ctx.createGain(), ctx.createGain()], cur: 0 });
    const E = pair(), L = pair();
    // pre-delay: a gap before the room answers
    const pre = ctx.createDelay(0.3); pre.delayTime.value = preK ? preMs(preK.get()) / 1000 : 0.01; input.connect(pre);
    for (const P of [E, L]) P.conv.forEach((c, i) => { c.normalize = false; pre.connect(c); c.connect(P.cg[i]).connect(wet); P.cg[i].gain.value = i ? 0 : 1; });
    input.connect(dry).connect(out); wet.connect(out);
    // a slow motion in the tail: two softly wandering copies, so it never sits still and metallic
    for (const [ms, hz] of [[11, 0.21], [17, 0.33]]) {
      const d = ctx.createDelay(0.05), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
      d.delayTime.value = ms / 1000; lfo.frequency.value = hz; lg.gain.value = 0.0009; lfo.connect(lg).connect(d.delayTime); lfo.start();
      g.gain.value = 0.16; wet.connect(d).connect(g).connect(out);
    }
    A = { ctx, input, dry, wet, out, E, L, src: null, pre };
    AudioCore.register(NAME, { out: AudioCore.safe(ctx, out), in: input });
    A.meter = ctx.createAnalyser(); A.meter.fftSize = 512; input.connect(A.meter);
    setMix();
    if (latest && latest.sr === ctx.sampleRate) applyIR(latest); else request();
    return A;
  }
  function swapIn(P, data, fade) {
    const ch = data.length, buf = A.ctx.createBuffer(ch, data[0].length, A.ctx.sampleRate);
    data.forEach((d, i) => buf.copyToChannel(d, i));
    const next = 1 - P.cur, t = A.ctx.currentTime;
    // one speaker hears both input channels; a stereo pair hears left and right apart (true stereo, four responses)
    P.conv[next].channelCountMode = "explicit"; P.conv[next].channelCount = ch === 4 ? 2 : 1;
    P.conv[next].buffer = buf;
    P.cg[next].gain.cancelScheduledValues(t); P.cg[next].gain.setValueAtTime(P.cg[next].gain.value, t); P.cg[next].gain.linearRampToValueAtTime(1, t + fade);
    P.cg[P.cur].gain.cancelScheduledValues(t); P.cg[P.cur].gain.setValueAtTime(P.cg[P.cur].gain.value, t); P.cg[P.cur].gain.linearRampToValueAtTime(0, t + fade);
    P.cur = next;
  }
  function applyIR(r) {
    if (!A || r.sr !== A.ctx.sampleRate) return;
    if (r.late) swapIn(A.L, r.late, 0.25);
    swapIn(A.E, r.early, r.draft ? 0.05 : 0.25);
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
  function showDirect() { let d = Infinity; for (const S of speakers()) for (const E of ears()) d = Math.min(d, Math.hypot(S[0] - E[0], S[1] - E[1])); $("[data-rv-echo]").textContent = `${(d / 0.343).toFixed(0)} ms`; }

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
    if (latest && latest.sr === A.ctx.sampleRate) { const b = A.ctx.createBuffer(latest.data.length, latest.data[0].length, latest.sr); latest.data.forEach((d, i) => b.copyToChannel(d, i)); const s = A.ctx.createBufferSource(); s.buffer = b; s.connect(A.out); s.start(); }
  });

  // ---------- controls ----------
  const hToKnob = (h) => (100 * Math.log(h / 1.8)) / Math.log(40 / 1.8);
  let soonT = 0;
  const soon = () => { clearTimeout(soonT); soonT = setTimeout(request, 180); };
  const heightK = AudioCore.knob($("[data-rv-knob='height']"), (v) => { room.h = 1.8 * Math.pow(40 / 1.8, v / 100); $("[data-rv-height]").textContent = `${room.h.toFixed(1)} m`; soon(); });
  const furnK = AudioCore.knob($("[data-rv-knob='furn']"), (v) => { if (!room) return; room.furn = v; $("[data-rv-furn]").textContent = `${v}%`; soon(); });
  const mixK = AudioCore.knob($("[data-rv-knob='mix']"), (v) => { $("[data-rv-mix]").textContent = `${v}%`; setMix(); });
  var preMs = (v) => Math.round(Math.pow(v / 100, 1.6) * 200);
  var preK = AudioCore.knob($("[data-rv-knob='pre']"), (v) => { $("[data-rv-pre]").textContent = `${preMs(v)} ms`; if (A) A.pre.delayTime.setTargetAtTime(preMs(v) / 1000, A.ctx.currentTime, 0.03); });
  $("[data-rv-pre]").textContent = `${preMs(preK.get())} ms`;
  $("[data-rv-mix]").textContent = `${mixK.get()}%`;
  const matSel = { walls: $("[data-rv-mat='walls']"), floor: $("[data-rv-mat='floor']"), ceiling: $("[data-rv-mat='ceiling']") };
  Object.entries(matSel).forEach(([k, sel]) => {
    sel.replaceChildren(...MATERIALS.map((m) => new Option(m, m)));
    sel.addEventListener("change", () => { remember(); room[k] = sel.value; if (k === "walls") room.wallMats = []; drawPlan(); request(); });
  });
  // ---------- undo ----------
  const past = [], undoBtn = $("[data-rv-undo]");
  let restoring = false, here = false;
  const snapR = () => JSON.stringify({ room, src, lis, srcL, srcR, micL, micR, spk, mic });
  function remember() {
    if (restoring || !room) return;
    const st = snapR(); if (past[past.length - 1] === st) return;
    past.push(st); if (past.length > 80) past.shift(); undoBtn.disabled = false;
  }
  function undo() {
    if (!past.length) return;
    restoring = true;
    const st = JSON.parse(past.pop());
    room = st.room; src = st.src; lis = st.lis; srcL = st.srcL; srcR = st.srcR; micL = st.micL; micR = st.micR;
    sel = null; showObj();
    Object.entries(matSel).forEach(([k, el]) => { el.value = room[k]; });
    heightK.set(hToKnob(room.h)); furnK.set(room.furn);
    setSpk(st.spk); setMic(st.mic);
    fit = null; paths = quickPaths(); showDirect(); drawPlan(); request();
    restoring = false; undoBtn.disabled = !past.length;
  }
  undoBtn.addEventListener("click", undo);
  document.addEventListener("pointerdown", (e) => { here = root.contains(e.target); }, true);
  document.addEventListener("keydown", (e) => { if (here && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); undo(); } });
  // the knobs: one step for each turn
  ["height", "furn"].forEach((k) => $(`[data-rv-knob='${k}'] svg`).addEventListener("pointerdown", remember, true));
  const segSet = (el, v) => el.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
  var micSel = $("[data-rv-mic]"), spkSel = $("[data-rv-spk]");
  function setSpk(v) {
    spk = v; segSet(spkSel, v);
    if (v === "stereo" && (!srcL || !srcR)) { const E = micL && micR && mic === "split" ? mid([micL, micR]) : lis, face = Math.atan2(src[1] - E[1], src[0] - E[0]); [srcL, srcR] = pairAt(src, face, 1.6); }
    keepInside(); paths = quickPaths(); showDirect(); drawPlan();
  }
  function setMic(v) {
    mic = v; segSet(micSel, v);
    if (v === "split" && (!micL || !micR)) { const S = srcL && srcR && spk === "stereo" ? mid([srcL, srcR]) : src, face = Math.atan2(S[1] - lis[1], S[0] - lis[0]); [micL, micR] = pairAt(lis, face, 1.4); }
    keepInside(); paths = quickPaths(); showDirect(); drawPlan();
  }
  spkSel.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && b.dataset.v !== spk) { remember(); setSpk(b.dataset.v); request(); } });
  micSel.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && b.dataset.v !== mic) { remember(); setMic(b.dataset.v); request(); } });
  // ---------- presets: the built-in rooms and your own (saved in this browser, or as a file) ----------
  function loadRoom(name) {
    const r = ROOMS[name];
    const [cx, cy] = centroid(r.pts), xs = r.pts.map((p) => p[0]), w = Math.max(...xs) - Math.min(...xs);
    let s = [+(cx - w * 0.22).toFixed(1), +(cy - 0.3).toFixed(1)], l = [+(cx + w * 0.22).toFixed(1), +(cy + 0.2).toFixed(1)];
    if (!inside(r.pts, ...s)) s = [cx, cy - 0.5];
    if (!inside(r.pts, ...l)) l = [cx, cy + 0.5];
    applyPreset({ room: { pts: r.pts, h: r.h, walls: r.walls, wallMats: r.wallMats || [], floor: r.floor, ceiling: r.ceiling, furn: r.furn, objects: r.objects || [] }, src: s, lis: l, spk, mic });
  }
  function applyPreset(p) {
    const r = p.room;
    room = { pts: r.pts.map((q) => q.slice()), h: r.h, walls: r.walls, wallMats: (r.wallMats || []).slice(), floor: r.floor, ceiling: r.ceiling, furn: r.furn ?? 30, objects: (r.objects || []).map((o) => ({ pts: o.pts.map((q) => q.slice()), h: o.h, mat: o.mat })) };
    src = p.src.slice(); lis = p.lis.slice(); sel = null;
    srcL = p.srcL ? p.srcL.slice() : null; srcR = p.srcR ? p.srcR.slice() : null; micL = p.micL ? p.micL.slice() : null; micR = p.micR ? p.micR.slice() : null;
    spk = p.spk || spk; mic = p.mic || mic;
    if (spk === "stereo" && (!srcL || !srcR)) srcL = srcR = null;
    if (mic === "split" && (!micL || !micR)) micL = micR = null;
    const sp = spk, mc = mic; spk = "mono"; mic = "binaural"; setMic(mc); setSpk(sp); setMic(mc); showObj();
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
  const snapshot = (name) => ({ name, room: { ...room, pts: room.pts.map((q) => q.slice()), wallMats: (room.wallMats || []).slice(), objects: (room.objects || []).map((o) => ({ pts: o.pts.map((q) => q.slice()), h: o.h, mat: o.mat })) }, src: src.slice(), lis: lis.slice(), mic, spk, srcL, srcR, micL, micR, mix: mixK.get() });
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
    if (v.startsWith("b:") || v.startsWith("u:")) remember();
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
    if (!fit) {
      const W = plan.clientWidth, H = plan.clientHeight; // read only when the fit is worked out (reading sizes forces layout)
      const xs = room.pts.map((p) => p[0]), ys = room.pts.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const s = Math.min((W - 80) / (x1 - x0), (H - 70) / (y1 - y0));
      fit = { s, ox: (W - (x1 - x0) * s) / 2 - x0 * s, oy: (H - (y1 - y0) * s) / 2 - y0 * s };
    }
    return fit;
  }
  const toPx = (p) => { const f = view(); return [p[0] * f.s + f.ox, p[1] * f.s + f.oy]; };
  const toM = (x, y) => { const f = view(); return [(x - f.ox) / f.s, (y - f.oy) / f.s]; };
  // how each material looks on the plan: a colour, a weight, a texture
  const LOOK = {
    Concrete: { c: "#8d939a", w: 6 }, Brick: { c: "#c0623f", w: 7, dash: [9, 2] }, Stone: { c: "#a89f8e", w: 7, dash: [14, 3] },
    Tile: { c: "#cfe0ea", w: 4, dash: [5, 2] }, Metal: { c: "#c3ccd8", w: 3, glow: 1 }, Plaster: { c: "#efe6cd", w: 4 },
    Drywall: { c: "#dcd7cc", w: 4, dash: [18, 2] }, Wood: { c: "#b8804c", w: 5, dash: [16, 3] }, Glass: { c: "#8fd3ff", w: 2.5, dash: [12, 5], glow: 1 },
    Carpet: { c: "#9277c2", w: 6 }, Curtains: { c: "#cf5f84", w: 5, wave: 1 }, "Acoustic panels": { c: "#58a886", w: 8, dash: [7, 3] },
  };
  const look = (m) => LOOK[m] || LOOK.Plaster;
  // a floor or object texture for a material, made once
  const textures = {};
  function texture(mat, strong) {
    const key = mat + (strong ? "+" : "");
    if (textures[key]) return textures[key];
    const c = document.createElement("canvas"), n = 24; c.width = c.height = n;
    const g = c.getContext("2d"), col = look(mat).c, a = strong ? 0.4 : 0.14;
    g.globalAlpha = a; g.fillStyle = col; g.fillRect(0, 0, n, n);
    g.globalAlpha = a * 1.4; g.strokeStyle = col; g.lineWidth = 1;
    const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
    if (mat === "Wood") { line(0, 6, n, 6); line(0, 18, n, 18); line(9, 0, 9, 6); line(20, 6, 20, 18); line(4, 18, 4, n); }
    else if (mat === "Tile") { line(0, 0.5, n, 0.5); line(0.5, 0, 0.5, n); line(0, 12.5, n, 12.5); line(12.5, 0, 12.5, n); }
    else if (mat === "Stone" || mat === "Brick") { line(0, 8, n, 8); line(0, 16, n, 16); line(6, 0, 6, 8); line(18, 8, 18, 16); line(10, 16, 10, n); }
    else if (mat === "Metal") { line(0, n, n, 0); line(-6, 12, 12, -6); line(12, n + 6, n + 6, 12); }
    else if (mat === "Carpet" || mat === "Curtains" || mat === "Acoustic panels") { g.fillStyle = col; for (let i = 0; i < 18; i++) g.fillRect((i * 7) % n, (i * 11) % n, 1.5, 1.5); }
    else if (mat === "Concrete") { g.fillStyle = col; for (let i = 0; i < 10; i++) g.fillRect((i * 13) % n, (i * 5) % n, 1, 1); }
    return (textures[key] = pg.createPattern(c, "repeat"));
  }
  function strokeWall(a, b, mat, hot) {
    const L = look(mat), [x1, y1] = toPx(a), [x2, y2] = toPx(b);
    pg.save();
    if (L.glow || hot) { pg.shadowColor = hot ? "#ffd27a" : L.c; pg.shadowBlur = hot ? 12 : 6; }
    pg.strokeStyle = hot ? "#ffd27a" : L.c; pg.lineWidth = L.w; pg.lineCap = "butt"; pg.setLineDash(L.dash || []);
    pg.beginPath();
    if (L.wave) {
      // curtains: a soft wave along the wall
      const len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, Math.round(len / 7)), nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
      for (let i = 0; i <= n; i++) { const t = i / n, o = Math.sin(t * n * Math.PI) * 2.5, x = x1 + (x2 - x1) * t + nx * o, y = y1 + (y2 - y1) * t + ny * o; i ? pg.lineTo(x, y) : pg.moveTo(x, y); }
    } else { pg.moveTo(x1, y1); pg.lineTo(x2, y2); }
    pg.stroke(); pg.restore();
  }
  // the plan is drawn once and kept: the live particles draw over a copy of it each frame
  let planCache = null;
  function drawPlan() { planCache = null; paintPlan(); }
  function blitPlan() {
    if (planCache && planCache.width === plan.width && planCache.height === plan.height) { pg.setTransform(1, 0, 0, 1, 0, 0); pg.drawImage(planCache, 0, 0); const dpr = Math.min(2, window.devicePixelRatio || 1); pg.setTransform(dpr, 0, 0, dpr, 0, 0); return; }
    paintPlan();
    if (!planCache) planCache = document.createElement("canvas");
    planCache.width = plan.width; planCache.height = plan.height; planCache.getContext("2d").drawImage(plan, 0, 0);
  }
  ["pointermove", "pointerdown", "pointerup", "pointerleave"].forEach((t) => plan.addEventListener(t, () => { planCache = null; }));
  ["input", "change", "click"].forEach((t) => root.addEventListener(t, () => { planCache = null; }));
  function paintPlan() {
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
    const polyPath = (pts) => { pg.beginPath(); pts.forEach((p, i) => { const [x, y] = toPx(p); if (i) pg.lineTo(x, y); else pg.moveTo(x, y); }); pg.closePath(); };
    // the floor, in its material
    polyPath(room.pts); pg.fillStyle = texture(room.floor); pg.fill();
    if (hover && hover.kind === "floor" && tool === "paint") { pg.fillStyle = "rgba(255,210,122,0.08)"; pg.fill(); }
    // echo paths: single bounces orange, double bounces blue
    for (const p of paths) {
      const o = p.length - 2;
      pg.strokeStyle = o === 1 ? "rgba(255,170,90,0.55)" : "rgba(120,190,255,0.18)"; pg.lineWidth = o === 1 ? 1.2 : 1;
      pg.beginPath(); p.forEach((q, i) => { const [x, y] = toPx(q); if (i) pg.lineTo(x, y); else pg.moveTo(x, y); }); pg.stroke();
    }
    // objects, in their material, with their height
    (room.objects || []).forEach((o, i) => {
      polyPath(o.pts); pg.fillStyle = texture(o.mat, true); pg.fill();
      const hot = (hover && hover.kind === "obj" && hover.o === i) || sel === i;
      pg.strokeStyle = hot ? "#ffd27a" : look(o.mat).c; pg.lineWidth = sel === i ? 2.5 : 1.5; pg.setLineDash(sel === i ? [5, 3] : []); pg.stroke(); pg.setLineDash([]);
      const [cx, cy] = toPx(centroid(o.pts));
      pg.fillStyle = "rgba(233,223,196,0.85)"; pg.font = "10px ui-monospace, monospace"; pg.textAlign = "center";
      const ob = o.pts.map(toPx), ow = Math.max(...ob.map((q) => q[0])) - Math.min(...ob.map((q) => q[0]));
      if (ow > 44 || sel === i || (hover && hover.kind === "obj" && hover.o === i)) pg.fillText(`${o.h.toFixed(1)} m`, cx, cy + 3);
      if (sel === i) o.pts.forEach((p) => { const [x, y] = toPx(p); pg.fillStyle = "#ffd27a"; pg.fillRect(x - 3.5, y - 3.5, 7, 7); });
    });
    // the speakers to the listening point
    const E = mid(ears());
    for (const S of speakers()) { const [a, b] = toPx(S), [c, d] = toPx(E); pg.strokeStyle = "rgba(255,255,255,0.35)"; pg.setLineDash([4, 4]); pg.beginPath(); pg.moveTo(a, b); pg.lineTo(c, d); pg.stroke(); pg.setLineDash([]); }
    // walls, each in its own material
    room.pts.forEach((p, i) => strokeWall(p, room.pts[(i + 1) % room.pts.length], wallMat(i), hover && hover.kind === "wall" && hover.i === i && tool !== "move"));
    // wall lengths, outside each wall
    let sa = 0; room.pts.forEach((p, i) => { const q = room.pts[(i + 1) % room.pts.length]; sa += p[0] * q[1] - q[0] * p[1]; });
    pg.font = "11px ui-monospace, monospace"; pg.textAlign = "center";
    room.pts.forEach((p, i) => {
      const q = room.pts[(i + 1) % room.pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L * f.s < 40) return;
      const [x, y] = toPx([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      let nx = (q[1] - p[1]) / L, ny = -(q[0] - p[0]) / L; if (sa < 0) { nx = -nx; ny = -ny; }
      const off = 14 + Math.abs(nx) * 20, showMat = hover && hover.kind === "wall" && hover.i === i;
      pg.fillStyle = showMat ? "#ffd27a" : "rgba(233,223,196,0.6)";
      pg.fillText(showMat ? `${L.toFixed(1)} m \u00b7 ${wallMat(i)}` : `${L.toFixed(1)} m`, x + nx * off, y + ny * off + 4);
    });
    if (hover && hover.kind === "floor" && tool === "paint") { const [x, y] = toPx(centroid(room.pts)); pg.fillStyle = "#ffd27a"; pg.fillText(`Floor \u00b7 ${room.floor}`, x, y - 10); }
    if (hover && hover.kind === "obj") { const o = room.objects[hover.o], [x, y] = toPx(centroid(o.pts)); pg.fillStyle = "#ffd27a"; pg.fillText(o.mat, x, y - 9); }
    if (tool !== "paint" && tool !== "object") room.pts.forEach((p, i) => { const [x, y] = toPx(p); pg.fillStyle = hover && hover.kind === "pt" && hover.i === i ? "#ffd27a" : "#efe6cd"; pg.fillRect(x - 4, y - 4, 8, 8); });
    // speakers: orange, L and R when a pair
    const spkGlyph = (p, label) => {
      const [x, y] = toPx(p); pg.fillStyle = "#ff8a3d"; pg.beginPath(); pg.arc(x, y, 9, 0, 2 * Math.PI); pg.fill();
      pg.fillStyle = "#1a0d04"; if (label) { pg.font = "bold 10px ui-monospace, monospace"; pg.textAlign = "center"; pg.fillText(label, x, y + 3.5); } else { pg.beginPath(); pg.arc(x, y, 3.5, 0, 2 * Math.PI); pg.fill(); }
    };
    if (spk === "stereo") { spkGlyph(srcL, "L"); spkGlyph(srcR, "R"); } else spkGlyph(src, "");
    // mics: a pair at the listener, or a left and right mic each pointing at the speakers
    const S0 = mid(speakers());
    if (mic === "split") {
      [[micL, "L"], [micR, "R"]].forEach(([p, label]) => {
        const [x, y] = toPx(p), ax = Math.atan2(S0[1] - p[1], S0[0] - p[0]);
        pg.fillStyle = "rgba(143,211,255,0.18)"; pg.beginPath(); pg.arc(x, y, 11, 0, 2 * Math.PI); pg.fill();
        pg.strokeStyle = "#8fd3ff"; pg.lineWidth = 2; pg.beginPath(); pg.moveTo(x, y); pg.lineTo(x + Math.cos(ax) * 13, y + Math.sin(ax) * 13); pg.stroke();
        pg.fillStyle = "#8fd3ff"; pg.beginPath(); pg.arc(x, y, 4, 0, 2 * Math.PI); pg.fill();
        pg.font = "bold 10px ui-monospace, monospace"; pg.textAlign = "center"; pg.fillText(label, x, y - 13);
      });
    } else if (mic === "binaural") {
      const [lx, ly] = toPx(lis), facing = Math.atan2(S0[1] - lis[1], S0[0] - lis[0]), r = 9;
      pg.fillStyle = "rgba(143,211,255,0.18)"; pg.beginPath(); pg.arc(lx, ly, 15, 0, 2 * Math.PI); pg.fill();
      pg.fillStyle = "#8fd3ff"; pg.beginPath(); pg.arc(lx, ly, r, 0, 2 * Math.PI); pg.fill();
      pg.beginPath(); pg.moveTo(lx + Math.cos(facing) * (r + 6), ly + Math.sin(facing) * (r + 6)); pg.lineTo(lx + Math.cos(facing + 0.5) * r, ly + Math.sin(facing + 0.5) * r); pg.lineTo(lx + Math.cos(facing - 0.5) * r, ly + Math.sin(facing - 0.5) * r); pg.fill();
      for (const sg of [-1, 1]) { const a = facing + (sg * Math.PI) / 2; pg.beginPath(); pg.ellipse(lx + Math.cos(a) * r, ly + Math.sin(a) * r, 2.5, 4, a, 0, 2 * Math.PI); pg.fill(); }
      pg.fillStyle = "#0b1220"; pg.beginPath(); pg.arc(lx, ly, 3, 0, 2 * Math.PI); pg.fill();
    } else {
      const [lx, ly] = toPx(lis), facing = Math.atan2(S0[1] - lis[1], S0[0] - lis[0]);
      pg.fillStyle = "rgba(143,211,255,0.18)"; pg.beginPath(); pg.arc(lx, ly, 13, 0, 2 * Math.PI); pg.fill();
      const spacing = mic === "ab" ? 0.6 : 0.17, ang = mic === "ab" ? 0 : (55 * Math.PI) / 180, left = [Math.sin(facing), -Math.cos(facing)];
      [[1, -ang], [-1, ang]].forEach(([sgn, da]) => {
        const mpx = Math.max(5, (spacing / 2) * f.s), x = lx + left[0] * mpx * sgn, y = ly + left[1] * mpx * sgn, ax = facing + da;
        pg.strokeStyle = "#8fd3ff"; pg.lineWidth = 2; pg.beginPath(); pg.moveTo(x, y); pg.lineTo(x + Math.cos(ax) * 12, y + Math.sin(ax) * 12); pg.stroke();
        pg.fillStyle = "#8fd3ff"; pg.beginPath(); pg.arc(x, y, 3.5, 0, 2 * Math.PI); pg.fill();
      });
    }
  }
  const wallAt = (x, y) => {
    let best = -1, bd = 10;
    room.pts.forEach((p, i) => {
      const q = room.pts[(i + 1) % room.pts.length], [ax, ay] = toPx(p), [bx, by] = toPx(q);
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
      const d = Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  };
  function pick(x, y) {
    const near = (p, r) => { const [px, py] = toPx(p); return Math.hypot(px - x, py - y) < r; };
    if (spk === "stereo") { if (near(srcL, 12)) return { kind: "srcL" }; if (near(srcR, 12)) return { kind: "srcR" }; } else if (near(src, 12)) return { kind: "src" };
    if (mic === "split") { if (near(micL, 12)) return { kind: "micL" }; if (near(micR, 12)) return { kind: "micR" }; } else if (near(lis, 14)) return { kind: "lis" };
    const objs = room.objects || [];
    if (sel != null && objs[sel]) for (let i = 0; i < objs[sel].pts.length; i++) if (near(objs[sel].pts[i], 8)) return { kind: "opt", o: sel, i };
    if (tool !== "paint") for (let i = 0; i < room.pts.length; i++) if (near(room.pts[i], 9)) return { kind: "pt", i };
    const m = toM(x, y);
    for (let o = objs.length - 1; o >= 0; o--) if (inside(objs[o].pts, m[0], m[1])) return { kind: "obj", o };
    const w = wallAt(x, y); if (w >= 0) return { kind: "wall", i: w };
    if (inside(room.pts, m[0], m[1])) return { kind: "floor" };
    return null;
  }
  const pos = (e) => { const r = plan.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const snap = (p) => p.map((v) => Math.round(v * 10) / 10);
  let raf = 0;
  const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paths = quickPaths(); showDirect(); drawPlan(); }); };
  // the selected object's bar: name, height, remove
  const objbar = $("[data-rv-objbar]"), objH = $("[data-rv-objh]"), objHv = $("[data-rv-objhv]");
  function showObj() {
    const o = sel != null && room && room.objects[sel];
    objbar.hidden = !o; if (!o) return;
    $("[data-rv-objname]").textContent = o.mat;
    objH.max = String(Math.max(0.5, Math.min(room.h, 12))); objH.value = String(o.h); objHv.textContent = `${o.h.toFixed(1)} m`;
  }
  objH.addEventListener("input", () => { const o = room.objects[sel]; if (!o) return; o.h = +objH.value; objHv.textContent = `${o.h.toFixed(1)} m`; drawPlan(); soon(); });
  objH.addEventListener("pointerdown", remember);
  $("[data-rv-objdel]").addEventListener("click", () => { if (sel == null) return; remember(); room.objects.splice(sel, 1); sel = null; showObj(); redraw(); request(); });
  // tools and the paint swatches
  const swatches = $("[data-rv-swatches]");
  swatches.replaceChildren(...MATERIALS.map((name) => { const b = document.createElement("button"); b.type = "button"; b.className = "rv__swatch"; b.title = name; b.setAttribute("aria-label", name); b.dataset.mat = name; b.style.setProperty("--sw", look(name).c); b.setAttribute("aria-pressed", String(name === paint)); return b; }));
  swatches.addEventListener("click", (e) => { const b = e.target.closest("[data-mat]"); if (!b) return; paint = b.dataset.mat; swatches.querySelectorAll("[data-mat]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); });
  function setTool(t) {
    tool = t; $$("[data-rv-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.rvTool === t)));
    swatches.hidden = t !== "paint" && t !== "object";
    plan.style.cursor = t === "object" ? "crosshair" : t === "paint" ? "cell" : "";
    drawPlan();
  }
  $$("[data-rv-tool]").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.rvTool)));
  plan.addEventListener("pointerdown", (e) => {
    const [x, y] = pos(e), hit = pick(x, y), m = snap(toM(x, y));
    if (e.button === 2) {
      if ((hit && hit.kind === "pt" && room.pts.length > 3) || (hit && hit.kind === "obj")) remember();
      if (hit && hit.kind === "pt" && room.pts.length > 3) { room.pts.splice(hit.i, 1); if (room.wallMats) room.wallMats.splice(hit.i, 1); keepInside(); redraw(); request(); }
      else if (hit && hit.kind === "obj") { room.objects.splice(hit.o, 1); sel = null; showObj(); redraw(); request(); }
      return;
    }
    if (tool === "paint") {
      if (!hit || !["wall", "obj", "floor"].includes(hit.kind)) return;
      remember();
      if (hit.kind === "wall") { room.wallMats = room.wallMats || []; room.wallMats[hit.i] = paint; }
      else if (hit.kind === "obj") { room.objects[hit.o].mat = paint; if (sel === hit.o) showObj(); }
      else if (hit.kind === "floor") { room.floor = paint; matSel.floor.value = paint; }
      else return;
      drawPlan(); request(); return;
    }
    if (tool === "object") {
      if (!inside(room.pts, m[0], m[1])) return;
      remember();
      room.objects.push({ pts: [m.slice(), m.slice(), m.slice(), m.slice()], h: 1, mat: paint });
      sel = room.objects.length - 1; plan.setPointerCapture(e.pointerId); drag = { kind: "new", a: m }; showObj(); return;
    }
    if (tool === "wall" && hit && hit.kind === "wall") {
      // a new corner in the wall, pulled out as it is dragged: two walls where there was one
      remember();
      room.pts.splice(hit.i + 1, 0, m.slice());
      if (room.wallMats && room.wallMats.length) room.wallMats.splice(hit.i + 1, 0, room.wallMats[hit.i] || null);
      plan.setPointerCapture(e.pointerId); drag = { kind: "pt", i: hit.i + 1 }; redraw(); return;
    }
    if (!hit || hit.kind === "floor" || hit.kind === "wall") { if (sel != null) { sel = null; showObj(); drawPlan(); } return; }
    remember();
    if (hit.kind === "obj") { sel = hit.o; showObj(); drag = { kind: "obj", o: hit.o, from: m, orig: room.objects[hit.o].pts.map((q) => q.slice()) }; }
    else drag = hit;
    plan.setPointerCapture(e.pointerId);
  });
  plan.addEventListener("pointermove", (e) => {
    const [x, y] = pos(e);
    if (!drag) {
      const h = pick(x, y);
      if (tool === "move") plan.style.cursor = h && h.kind !== "floor" && h.kind !== "wall" ? "grab" : "";
      else if (tool === "wall") plan.style.cursor = h && (h.kind === "wall" || h.kind === "pt") ? "copy" : "";
      if (JSON.stringify(h) !== JSON.stringify(hover)) { hover = h; drawPlan(); }
      return;
    }
    const m = snap(toM(x, y)), inRoom = inside(room.pts, m[0], m[1]);
    if (drag.kind === "pt") { room.pts[drag.i] = m; keepInside(); }
    else if (drag.kind === "new") { const a = drag.a, o = room.objects[sel]; if (inRoom) o.pts = [[a[0], a[1]], [m[0], a[1]], [m[0], m[1]], [a[0], m[1]]]; }
    else if (drag.kind === "obj") {
      const dx = m[0] - drag.from[0], dy = m[1] - drag.from[1], next = drag.orig.map((q) => [+(q[0] + dx).toFixed(1), +(q[1] + dy).toFixed(1)]);
      if (next.every((q) => inside(room.pts, q[0], q[1]))) room.objects[drag.o].pts = next;
    } else if (drag.kind === "opt") { if (inRoom) room.objects[drag.o].pts[drag.i] = m; }
    else if (inRoom) {
      if (drag.kind === "src") src = m; else if (drag.kind === "lis") lis = m;
      else if (drag.kind === "srcL") srcL = m; else if (drag.kind === "srcR") srcR = m;
      else if (drag.kind === "micL") micL = m; else if (drag.kind === "micR") micR = m;
    }
    redraw(); draftNow();
  });
  ["pointerup", "pointercancel"].forEach((t) => plan.addEventListener(t, () => {
    if (!drag) return;
    if (drag.kind === "new") {
      // too small to be a thing: let it go
      const o = room.objects[sel], xs = o.pts.map((q) => q[0]), ys = o.pts.map((q) => q[1]);
      if (Math.max(...xs) - Math.min(...xs) < 0.2 || Math.max(...ys) - Math.min(...ys) < 0.2) { room.objects.splice(sel, 1); sel = null; }
      showObj();
    }
    drag = null; fit = null; redraw();
    if (past.length && past[past.length - 1] === snapR()) { past.pop(); undoBtn.disabled = !past.length; } else request();
  }));
  plan.addEventListener("contextmenu", (e) => e.preventDefault());
  plan.addEventListener("dblclick", (e) => {
    if (tool !== "move") return;
    const [x, y] = pos(e), best = wallAt(x, y);
    if (best >= 0) { remember(); room.pts.splice(best + 1, 0, snap(toM(x, y))); if (room.wallMats && room.wallMats.length) room.wallMats.splice(best + 1, 0, room.wallMats[best] || null); redraw(); request(); }
  });
  root.addEventListener("keydown", (e) => { if ((e.key === "Delete" || e.key === "Backspace") && sel != null && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); remember(); room.objects.splice(sel, 1); sel = null; showObj(); redraw(); request(); } });
  plan.tabIndex = 0;
  function keepInside() {
    const c = centroid(room.pts), inR = (p) => p && inside(room.pts, p[0], p[1]);
    if (!inR(src)) src = c.slice();
    if (!inR(lis)) lis = [c[0] + 0.5, c[1]];
    if (srcL && !inR(srcL)) srcL = [c[0] - 0.6, c[1]];
    if (srcR && !inR(srcR)) srcR = [c[0] - 0.6, c[1] + 0.8];
    if (micL && !inR(micL)) micL = [c[0] + 0.6, c[1]];
    if (micR && !inR(micR)) micR = [c[0] + 0.6, c[1] + 0.8];
    room.objects = (room.objects || []).filter((o) => { const q = centroid(o.pts); return inside(room.pts, q[0], q[1]); });
    if (sel != null && !room.objects[sel]) { sel = null; showObj(); }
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
    const ss = speakers();
    for (let i = 0; i < n && parts.length < 1800; i++) {
      const a = Math.random() * 2 * Math.PI, S = ss[i % ss.length];
      parts.push({ x: S[0], y: S[1], dx: Math.cos(a), dy: Math.sin(a), e: 1, b: 0, px: S[0], py: S[1] });
    }
  }
  // the walls as a flat array (x, y, dx, dy, absorption, then the box around each), rebuilt only when the room changes
  let wallBuf = null, wallKey = "";
  function wallsNow() {
    const objs = room.objects || [], key = JSON.stringify([room.pts, room.walls, room.wallMats, objs.map((o) => [o.pts, o.mat])]);
    if (key === wallKey && wallBuf) return wallBuf;
    const list = [...room.pts.map((q, i) => [q, room.pts[(i + 1) % room.pts.length], ABSORB[wallMat(i)] ?? 0.05]), ...objs.flatMap((o) => o.pts.map((q, i) => [q, o.pts[(i + 1) % o.pts.length], ABSORB[o.mat] ?? 0.05]))];
    wallBuf = new Float64Array(list.length * 9);
    list.forEach(([A, B, ab], i) => { const o = i * 9; wallBuf.set([A[0], A[1], B[0] - A[0], B[1] - A[1], ab, Math.min(A[0], B[0]), Math.max(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[1], B[1])], o); });
    wallKey = key;
    return wallBuf;
  }
  function stepParts(dt) {
    const v = speedNow(), objs = room.objects || [], W = wallsNow(), nW = W.length / 9;
    const afc = ((ABSORB[room.floor] ?? 0.05) + (ABSORB[room.ceiling] ?? 0.05)) / 2, earsNow = ears();
    const furn = (room.furn / 100) * 0.35;
    // the same for every particle this frame
    const lossFrame = Math.pow(1 - afc, (v * dt) / room.h) * Math.pow(1 - furn, (v * dt) / Math.max(2, room.h * 2)), hearR = 0.35 + 0.02 * v * dt, hearR2 = hearR * hearR;
    let near = 0;
    for (const p of parts) {
      p.px = p.x; p.py = p.y; p.hit = false;
      let left = v * dt, guard = 0;
      while (left > 1e-6 && guard++ < 4) {
        const qx = p.x + p.dx * left, qy = p.y + p.dy * left, mx = qx - p.x, my = qy - p.y;
        // the box this step sweeps: a wall outside it can't be crossed
        const bx0 = Math.min(p.x, qx), bx1 = Math.max(p.x, qx), by0 = Math.min(p.y, qy), by1 = Math.max(p.y, qy);
        let hit = -1, bt = 1;
        for (let w = 0, o = 0; w < nW; w++, o += 9) {
          if (W[o + 6] < bx0 || W[o + 5] > bx1 || W[o + 8] < by0 || W[o + 7] > by1) continue;
          const ax = W[o], ay = W[o + 1], sx = W[o + 2], sy = W[o + 3], den = mx * sy - my * sx;
          if (den > -1e-12 && den < 1e-12) continue;
          const t = ((ax - p.x) * sy - (ay - p.y) * sx) / den, u = ((ax - p.x) * my - (ay - p.y) * mx) / den;
          if (t > 1e-6 && t < bt && u >= 0 && u <= 1) { bt = t; hit = o; }
        }
        if (hit < 0) { p.x = qx; p.y = qy; break; }
        p.x += p.dx * left * bt; p.y += p.dy * left * bt; left *= 1 - bt;
        const sx = W[hit + 2], sy = W[hit + 3], L = Math.hypot(sx, sy), nx = -sy / L, ny = sx / L, dot = p.dx * nx + p.dy * ny;
        p.dx -= 2 * dot * nx; p.dy -= 2 * dot * ny;
        p.x += p.dx * 1e-4; p.y += p.dy * 1e-4;
        p.e *= 1 - W[hit + 4]; p.b++; p.hit = true;
      }
      // floor and ceiling, furniture, and air along the way
      p.e *= lossFrame;
      for (const E of earsNow) { const ex = p.x - E[0], ey = p.y - E[1]; if (ex * ex + ey * ey < hearR2) { near += p.e; break; } }
    }
    // only a particle that met a wall this frame can have slipped through one
    parts = parts.filter((p) => p.e > 0.015 && (!p.hit || (inside(room.pts, p.x, p.y) && !objs.some((o) => inside(o.pts, p.x, p.y)))));
    micGlow = Math.min(1, micGlow * 0.85 + near * 0.08);
  }
  function drawParts() {
    const f = view();
    pg.lineCap = "round";
    // one path per colour and brightness step (32 steps) instead of a stroke per particle
    const Q = 32, buckets = new Array(3 * Q);
    for (const p of parts) {
      const q = Math.min(Q - 1, Math.round(Math.min(1, Math.sqrt(p.e)) * (Q - 1))), k = (p.b > 1 ? 2 : p.b) * Q + q;
      (buckets[k] || (buckets[k] = [])).push(p);
    }
    for (let k = 0; k < buckets.length; k++) {
      const list = buckets[k]; if (!list) continue;
      const c = (k / Q) | 0, a = (k % Q) / (Q - 1);
      pg.strokeStyle = c === 0 ? `rgba(255,255,255,${a})` : c === 1 ? `rgba(255,170,90,${a})` : `rgba(120,190,255,${a * 0.85})`;
      pg.lineWidth = 1.5 + a; pg.beginPath();
      for (const p of list) { pg.moveTo(p.px * f.s + f.ox, p.py * f.s + f.oy); pg.lineTo(p.x * f.s + f.ox, p.y * f.s + f.oy); }
      pg.stroke();
    }
    if (micGlow > 0.02) for (const E of ears()) { const [lx, ly] = toPx(E); pg.fillStyle = `rgba(143,211,255,${micGlow * 0.6})`; pg.beginPath(); pg.arc(lx, ly, 14 + 10 * micGlow, 0, 2 * Math.PI); pg.fill(); }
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
    blitPlan(); drawParts();
  })(lastT);

  // ---------- impulse response display: left channel up, right channel down ----------
  const irc = $("[data-rv-ir]"), ig = irc.getContext("2d");
  function drawIR() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = irc.clientWidth, H = irc.clientHeight;
    irc.width = Math.round(W * dpr); irc.height = Math.round(H * dpr); ig.setTransform(dpr, 0, 0, dpr, 0, 0);
    ig.fillStyle = "#0b1220"; ig.fillRect(0, 0, W, H);
    if (!latest) return;
    const sr = latest.sr || 48000, D = latest.data, n = D[0].length, per = Math.max(1, Math.floor(n / W)), mixX = (latest.tMix * sr) / per;
    const chans = D.length === 4 ? [[D[0], D[2]], [D[1], D[3]]] : [[D[0]], [D[1]]];
    chans.forEach((ds, c) => {
      for (let x = 0; x < W; x++) {
        let pk = 0; for (let i = x * per; i < Math.min(n, (x + 1) * per); i++) { let v = 0; for (const d of ds) v += d[i]; pk = Math.max(pk, Math.abs(v)); }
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
