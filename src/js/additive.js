// Playable additive synth on /music/additive-resynthesis/. Presets come from the
// MUS 4460 analyzer (public/synth/presets); uploads and mic recordings are analyzed
// in the browser (public/synth/analyze.js in a worker) and never leave the computer.
document.querySelectorAll("[data-synth]").forEach((root) => {
  const base = root.dataset.synth;
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const status = $("[data-synth-status]");
  const info = $("[data-synth-info]");
  const barsCanvas = $("[data-synth-bars]");
  const mapCanvas = $("[data-synth-map]");
  const octOut = $("[data-synth-oct-out]");
  const keysEl = $("[data-synth-keys]");
  const fileIn = $("[data-synth-file]");
  const recBtn = $("[data-synth-record]");
  const midiBtn = $("[data-synth-midi]");
  const takeBtn = $("[data-synth-take]");
  const takeLink = $("[data-synth-download]");
  const yoursBtn = $("[data-synth-preset='yours']");
  const buildEl = $("[data-synth-build]");
  const zonesEl = $("[data-synth-zones]");
  const morphPanel = $("[data-synth-morph-panel]");
  const morphA = $("[data-synth-morph-a]");
  const morphB = $("[data-synth-morph-b]");
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const PRESETS = $$("[data-synth-preset]").filter((b) => !["yours", "morph"].includes(b.dataset.synthPreset)).map((b) => [b.dataset.synthPreset, b.textContent.trim()]);
  const noteName = (n) => NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
  const say = (t) => { status.textContent = t; };

  // ---------- background worker (analysis, instrument files) ----------
  const worker = new Worker(base + "analyze-worker.js");
  const pending = new Map();
  let rpc = 0;
  worker.onmessage = (e) => {
    const { id, progress, result, error } = e.data, p = pending.get(id);
    if (!p) return;
    if (progress) { if (p.onProgress) p.onProgress(progress); return; }
    pending.delete(id);
    if (error) p.reject(new Error(error)); else p.resolve(result);
  };
  const call = (op, data, transfer = [], onProgress) => new Promise((resolve, reject) => {
    const id = ++rpc;
    pending.set(id, { resolve, reject, onProgress });
    worker.postMessage({ id, op, ...data }, transfer);
  });

  // ---------- audio ----------
  let ctx = null, node = null, ready = null;
  const params = { attack: 0.003, release: 0.25, speed: 1, freeze: false, noise: 1, limit: 128, bright: 0, stretch: 0, glide: 0, width: 1, room: 0, formant: 1, vibrato: 0, bend: 0 };
  let morphValue = 0.5;
  function audio() {
    if (ready) return ready;
    if (!window.AudioContext || !window.AudioWorkletNode) {
      say("This browser can't run the synth. It needs Web Audio worklets (recent Chrome, Firefox or Safari).");
      return (ready = Promise.reject(new Error("no worklet")));
    }
    ctx = new AudioContext({ latencyHint: "interactive" });
    ready = ctx.audioWorklet.addModule(base + "synth-worklet.js").then(() => {
      node = new AudioWorkletNode(ctx, "additive-synth", { outputChannelCount: [2] });
      node.connect(ctx.destination);
      node.port.onmessage = onPort;
      for (const [name, value] of Object.entries(params)) post({ type: "param", name, value });
      post({ type: "morph", value: morphValue });
      if (inst) send();
    });
    return ready;
  }
  const wake = () => audio().then(() => ctx.state === "suspended" && ctx.resume()).catch(() => {});
  const post = (m) => node && node.port.postMessage(m);
  const strip = (z) => ({ amps: z.amps, ratios: z.ratios, rows: z.rows, partials: z.partials, rowMs: z.rowMs, gain: z.gain, loop: z.loop, root: z.root, f0: z.f0, noise: z.noise, noiseBands: z.noiseBands, noiseEdges: z.noiseEdges, resid: z.resid, residBands: z.residBands, residEdges: z.residEdges, pnoise: z.pnoise, pspread: z.pspread, align: z.align, pulse: z.pulse, stereo: z.stereo, extraSlots: z.extraSlots, lockRatios: z.lockRatios, B: z.B, model: z.model, transient: z.transient, harmonic: z.harmonic !== false });
  const send = () => inst && post({ type: "instrument", a: inst.zones.map(strip), b: inst.zonesB ? inst.zonesB.map(strip) : null });

  // ---------- notes ----------
  let inst = null, baseNote = 60, mapZone = 0;
  let meter = null, mapImage = null, mapFor = null, view = "partials";
  const held = new Map(); // source -> note
  const sustained = new Set();
  const stack = []; // held notes in the order pressed (for legato with glide on)
  let pedal = false;
  const nearest = (zones, note) => {
    let best = 0;
    zones.forEach((z, i) => {
      const d = Math.abs(z.root - note), b = Math.abs(zones[best].root - note);
      if (d < b || (d === b && z.root < zones[best].root)) best = i;
    });
    return best;
  };
  function noteOn(src, note, velocity = 100) {
    if (!inst || !inst.zones.length) return;
    wake().then(() => {
      if (!node || held.get(src) !== note) return;
      post({ type: "on", note, velocity });
    });
    sustained.delete(note);
    held.set(src, note);
    stack.push(note);
    paintKey(note, true);
    const z = nearest(inst.zones, note);
    if (z !== mapZone) { mapZone = z; drawMap(); }
  }
  function noteOff(src) {
    const note = held.get(src);
    if (note === undefined) return;
    held.delete(src);
    const top = stack[stack.length - 1];
    const at = stack.lastIndexOf(note);
    if (at >= 0) stack.splice(at, 1);
    if (params.glide > 0 && stack.length) {
      // legato: letting go of the sounding note glides back to the newest one still held
      if (note === top) post({ type: "on", note: stack[stack.length - 1], velocity: 100 });
      paintKey(note, false);
      return;
    }
    if ([...held.values()].includes(note)) return;
    if (pedal) { sustained.add(note); return; }
    post({ type: "off", note });
    paintKey(note, false);
  }
  function setPedal(on) {
    pedal = on;
    if (on) return;
    for (const note of sustained) { post({ type: "off", note }); paintKey(note, false); }
    sustained.clear();
  }

  // ---------- instruments ----------
  const cache = {};
  const custom = { label: "Your instrument", zones: [] };
  let mode = "cello";
  const zoneText = (z) => `${z.f0.toFixed(1)} Hz \u00b7 ${((z.rows * z.rowMs) / 1000).toFixed(1)} s \u00b7 ${z.loop ? "loops while held" : "plays once"}`;

  async function getPreset(id) {
    if (id === "yours") return custom;
    const label = PRESETS.find(([p]) => p === id)[1];
    if (!cache[id]) {
      say(`Loading ${label}\u2026`);
      const r = await call("fetch", { url: new URL(`${base}presets/${id}.bin`, location.href).href });
      cache[id] = { label, zones: r.zones };
      say("");
    }
    return cache[id];
  }

  function use(next) {
    inst = next;
    send();
    if (!inst.zones.length) { info.textContent = ""; drawMap(); labelKeys(); return; }
    const roots = inst.zones.map((z) => z.root).sort((a, b) => a - b);
    baseNote = Math.max(24, Math.min(84, 12 * Math.floor(roots[(roots.length - 1) >> 1] / 12)));
    mapZone = Math.min(mapZone, inst.zones.length - 1);
    octOut.textContent = noteName(baseNote);
    labelKeys();
    drawMap();
    if (inst.zonesB) info.textContent = `Morph \u00b7 ${inst.labelA} to ${inst.labelB}`;
    else if (inst.zones.length === 1) {
      const z = inst.zones[0];
      info.textContent = `${inst.label} \u00b7 ${noteName(z.root)} \u00b7 ${zoneText(z)}${z.B ? ` \u00b7 stretch B ${z.B.toExponential(1)}` : ""}${z.harmonic === false ? " \u00b7 inharmonic" : ""}${z.stereo ? " \u00b7 stereo" : ""}`;
    } else {
      const notes = inst.zones.map((z) => noteName(z.root));
      info.textContent = `${inst.label} \u00b7 ${inst.zones.length} samples \u00b7 ${notes.length > 5 ? `${notes[0]} to ${notes[notes.length - 1]}` : notes.join(", ")}`;
    }
  }

  async function select(id) {
    mode = id;
    $$("[data-synth-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.synthPreset === id)));
    morphPanel.hidden = id !== "morph";
    try {
      if (id === "morph") return await buildMorph();
      mapZone = 0;
      use(await getPreset(id));
    } catch {
      say("Couldn't load that instrument.");
    }
  }
  $$("[data-synth-preset]").forEach((b) => b.addEventListener("click", () => { wake(); select(b.dataset.synthPreset); }));

  // ---------- morph ----------
  function fillMorphOptions() {
    const opts = [...PRESETS, ...(custom.zones.length ? [["yours", "Your instrument"]] : [])];
    for (const sel of [morphA, morphB]) {
      const keep = sel.value;
      sel.replaceChildren(...opts.map(([v, t]) => new Option(t, v)));
      if (opts.some(([v]) => v === keep)) sel.value = keep;
    }
    if (!morphA.value || morphA.value === morphB.value) { morphA.value = "cello"; morphB.value = "flute"; }
  }
  async function buildMorph() {
    fillMorphOptions();
    const [a, b] = await Promise.all([getPreset(morphA.value), getPreset(morphB.value)]);
    if (!a.zones.length || !b.zones.length) return;
    mapZone = 0;
    use({ label: "Morph", labelA: morphA.selectedOptions[0].text, labelB: morphB.selectedOptions[0].text, zones: a.zones, zonesB: b.zones });
  }
  morphA.addEventListener("change", () => mode === "morph" && buildMorph());
  morphB.addEventListener("change", () => mode === "morph" && buildMorph());

  // ---------- sample list ----------
  let playing = null;
  function playOriginal(z) {
    wake().then(() => {
      if (!ctx || !z.audio) return;
      if (playing) try { playing.stop(); } catch {}
      const buf = ctx.createBuffer(1, z.audio.length, z.sr);
      buf.copyToChannel(z.audio, 0);
      playing = ctx.createBufferSource();
      playing.buffer = buf;
      playing.connect(ctx.destination);
      playing.start();
    });
  }
  function playResynth(z) {
    wake().then(() => post({ type: "audition", zone: strip(z), hz: z.f0, velocity: 127, duration: (z.rows * z.rowMs) / 1000, straight: true }));
  }
  const small = (text, label, fn) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "synth__small";
    b.textContent = text;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", fn);
    return b;
  };
  function renderZones() {
    buildEl.hidden = !custom.zones.length;
    yoursBtn.hidden = !custom.zones.length;
    zonesEl.replaceChildren(...custom.zones.map((z, i) => {
      const li = document.createElement("li");
      li.className = "synth__zone";
      const note = document.createElement("span");
      note.className = "synth__zone-note";
      note.textContent = noteName(z.root);
      const name = document.createElement("span");
      name.className = "synth__zone-name";
      name.textContent = z.name;
      const meta = document.createElement("span");
      meta.className = "synth__zone-meta mono";
      meta.textContent = zoneText(z);
      const btns = document.createElement("span");
      btns.className = "synth__zone-btns";
      if (z.audio) btns.append(small("Original", `Play the original ${z.name}`, () => playOriginal(z)));
      if (z.raw) btns.append(small("Trim", `Trim ${z.name}`, () => openTrim(z)));
      btns.append(
        small("Resynthesized", `Play ${z.name} resynthesized`, () => playResynth(z)),
        small("Remove", `Remove ${z.name}`, () => {
          if (editing && editing.zone === z) closeTrim();
          custom.zones.splice(i, 1);
          changed();
          if (mode === "yours") custom.zones.length ? use(custom) : select("cello");
        }),
      );
      li.append(note, name, meta, btns);
      return li;
    }));
    fillMorphOptions();
  }
  function changed() {
    renderZones();
    save();
  }
  function addZones(zones) {
    custom.zones.push(...zones);
    custom.zones.sort((a, b) => a.f0 - b.f0);
    changed();
    mode = "yours";
    $$("[data-synth-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.synthPreset === "yours")));
    morphPanel.hidden = true;
    mapZone = custom.zones.indexOf(zones[zones.length - 1]);
    use(custom);
  }

  // ---------- saving (IndexedDB) ----------
  const dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open("additive-synth", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const db = await dbp;
      if (!db) return;
      try { db.transaction("kv", "readwrite").objectStore("kv").put(custom.zones, "custom"); } catch {}
    }, 300);
  }
  async function restore() {
    const db = await dbp;
    if (!db) return;
    const req = db.transaction("kv").objectStore("kv").get("custom");
    req.onsuccess = () => {
      if (Array.isArray(req.result) && req.result.length) { custom.zones = req.result; renderZones(); }
    };
  }

  // ---------- export ----------
  $("[data-synth-export]").addEventListener("click", async () => {
    try {
      const zones = custom.zones.map(({ audio, sr, raw, trim, ...z }) => z);
      const buf = await call("encode", { inst: { name: "Instrument", zones } });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/octet-stream" }));
      a.download = "instrument.additive";
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (err) {
      say(`Export failed: ${err.message}`);
    }
  });

  // ---------- adding samples: audio files, instrument files, recordings ----------
  let queue = Promise.resolve(), recordings = 0;
  const enqueue = (job) => { queue = queue.then(job).catch((err) => say(err.message)); };

  // ---------- trimming ----------
  // Where the sound starts and ends: a 5 ms loudness envelope against the background noise (the
  // quietest tenth of the recording). Starts 10 ms before the first moment 12 dB above it, so an
  // attack isn't clipped, and ends 100 ms after the sound sinks back to the background.
  function autoTrim(mono, sr) {
    const w = Math.max(1, Math.round(0.005 * sr)), n = Math.floor(mono.length / w);
    if (n < 8) return [0, mono.length];
    const env = new Float32Array(n);
    for (let j = 0; j < n; j++) { let s = 0; for (let i = j * w; i < (j + 1) * w; i++) s += mono[i] * mono[i]; env[j] = Math.sqrt(s / w); }
    const sorted = Float32Array.from(env).sort(), floor = sorted[Math.floor(n * 0.1)], peak = sorted[n - 1];
    const on = Math.max(floor * 4, peak * 0.003), off = Math.max(floor * 2, peak * 0.001);
    let a = 0;
    while (a < n && env[a] < on) a++;
    if (a >= n) return [0, mono.length];
    let b = n - 1;
    while (b > a && env[b] < off) b--;
    return [Math.max(0, (a - 2) * w), Math.min(mono.length, (b + 21) * w)];
  }
  // a copy of [s, e) with a 2 ms fade in and a 20 ms fade out, so the cut never clicks
  function cut(x, s, e, sr) {
    const y = x.slice(s, e), fi = Math.min(y.length >> 2, Math.round(0.002 * sr)), fo = Math.min(y.length >> 2, Math.round(0.02 * sr));
    for (let i = 0; i < fi; i++) y[i] *= i / fi;
    for (let i = 0; i < fo; i++) y[y.length - 1 - i] *= i / fo;
    return y;
  }
  const monoOf = (raw) => (raw.right ? raw.left.map((v, i) => 0.5 * (v + raw.right[i])) : raw.left);

  // Analyze [s, e) of a take; the untrimmed take is kept with the sample so the trim can change.
  async function analyzeTake(raw, s, e, name, replace) {
    const left = cut(raw.left, s, e, raw.sr), right = raw.right ? cut(raw.right, s, e, raw.sr) : null;
    const audio = right ? left.map((v, i) => 0.5 * (v + right[i])) : left.slice();
    root.classList.add("is-busy");
    say(`Analyzing ${name}\u2026`);
    try {
      const z = await call("analyze", { samples: left, right, sr: raw.sr }, right ? [left.buffer, right.buffer] : [left.buffer], (msg) => say(`Analyzing ${name}: ${msg.toLowerCase()}\u2026`));
      const zone = { ...z, name, audio, sr: raw.sr, raw, trim: [s, e] };
      if (replace && custom.zones.includes(replace)) {
        custom.zones.splice(custom.zones.indexOf(replace), 1, zone);
        custom.zones.sort((a, b) => a.f0 - b.f0);
        changed();
        if (mode === "yours") use(custom);
      } else addZones([zone]);
      say("");
    } catch (err) {
      say(`${name}: ${err.message}`);
    } finally {
      root.classList.remove("is-busy");
    }
  }

  async function addAudio(arrayBuf, name) {
    await wake();
    let decoded;
    try {
      decoded = await (ctx || new AudioContext()).decodeAudioData(arrayBuf);
    } catch {
      say(`Couldn't read ${name}. Use a WAV, MP3, M4A or OGG of a single note.`);
      return;
    }
    // left and right go to the analyzer separately (it works on mid and side)
    const sr = decoded.sampleRate, max = 30 * sr;
    const raw = { sr, left: decoded.getChannelData(0).slice(0, max), right: decoded.numberOfChannels > 1 ? decoded.getChannelData(1).slice(0, max) : null };
    const [s, e] = autoTrim(monoOf(raw), sr);
    await analyzeTake(raw, s, e, name, null);
  }

  // ---------- trim editor ----------
  const trimEl = $("[data-synth-trim]"), wave = $("[data-synth-wave]"), trimInfo = $("[data-synth-trim-info]");
  let editing = null;
  function openTrim(z) {
    editing = { zone: z, raw: z.raw, mono: monoOf(z.raw), s: z.trim[0], e: z.trim[1], drag: null };
    $("[data-synth-trim-name]").textContent = z.name;
    trimEl.hidden = false;
    drawWave();
    trimEl.scrollIntoView({ block: "nearest" });
  }
  function closeTrim() { editing = null; trimEl.hidden = true; }
  function drawWave() {
    if (!editing) return;
    fit(wave);
    const g = wave.getContext("2d"), W = wave.width, H = wave.height, { mono, s, e, raw } = editing, n = mono.length;
    g.clearRect(0, 0, W, H);
    g.fillStyle = FG;
    for (let x = 0; x < W; x++) {
      let lo = 0, hi = 0;
      for (let i = Math.floor((x * n) / W), end = Math.floor(((x + 1) * n) / W); i < end; i++) { const v = mono[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      g.fillRect(x, H / 2 - hi * H * 0.48, 1, Math.max(1, (hi - lo) * H * 0.48));
    }
    const xs = (s / n) * W, xe = (e / n) * W;
    g.fillStyle = "rgba(0, 0, 0, 0.65)";
    g.fillRect(0, 0, xs, H);
    g.fillRect(xe, 0, W - xe, H);
    g.fillStyle = SIGNAL;
    g.fillRect(xs - 1, 0, 3, H);
    g.fillRect(xe - 2, 0, 3, H);
    trimInfo.textContent = `Start ${(s / raw.sr).toFixed(2)} s \u00b7 End ${(e / raw.sr).toFixed(2)} s \u00b7 Length ${((e - s) / raw.sr).toFixed(2)} s`;
  }
  const waveAt = (ev) => {
    const r = wave.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * editing.mono.length);
  };
  wave.addEventListener("pointerdown", (ev) => {
    if (!editing) return;
    const at = waveAt(ev);
    editing.drag = Math.abs(at - editing.s) <= Math.abs(at - editing.e) ? "s" : "e";
    wave.setPointerCapture(ev.pointerId);
    wave.dispatchEvent(new PointerEvent("pointermove", ev));
  });
  wave.addEventListener("pointermove", (ev) => {
    if (!editing || !editing.drag) return;
    const at = waveAt(ev), gap = Math.round(0.05 * editing.raw.sr);
    if (editing.drag === "s") editing.s = Math.min(at, editing.e - gap);
    else editing.e = Math.max(at, editing.s + gap);
    drawWave();
  });
  ["pointerup", "pointercancel"].forEach((t) => wave.addEventListener(t, () => { if (editing) editing.drag = null; }));
  $("[data-synth-trim-auto]").addEventListener("click", () => { [editing.s, editing.e] = autoTrim(editing.mono, editing.raw.sr); drawWave(); });
  $("[data-synth-trim-play]").addEventListener("click", () => wake().then(() => {
    const { raw, s, e } = editing, buf = ctx.createBuffer(raw.right ? 2 : 1, e - s, raw.sr);
    buf.copyToChannel(cut(raw.left, s, e, raw.sr), 0);
    if (raw.right) buf.copyToChannel(cut(raw.right, s, e, raw.sr), 1);
    if (playing) try { playing.stop(); } catch {}
    playing = ctx.createBufferSource();
    playing.buffer = buf;
    playing.connect(ctx.destination);
    playing.start();
  }));
  $("[data-synth-trim-apply]").addEventListener("click", () => {
    const { raw, s, e, zone } = editing;
    closeTrim();
    enqueue(() => analyzeTake(raw, s, e, zone.name, zone));
  });
  $("[data-synth-trim-cancel]").addEventListener("click", closeTrim);
  async function addFile(f) {
    if (f.size > 40e6) { say(`${f.name} is too big. Use a short clip of one note.`); return; }
    const buf = await f.arrayBuffer();
    const magic = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(4, buf.byteLength)));
    if (magic === "ADD1" || magic === "ADD2") {
      const r = await call("decode", { buffer: buf }, [buf]);
      addZones(r.zones.map((z, i) => ({ ...z, name: z.name || `${f.name} ${i + 1}` })));
    } else await addAudio(buf, f.name);
  }
  const addFiles = (files) => files.forEach((f) => enqueue(() => addFile(f)));
  fileIn.addEventListener("change", () => { addFiles([...fileIn.files]); fileIn.value = ""; });
  root.addEventListener("dragover", (e) => { e.preventDefault(); root.classList.add("is-drop"); });
  root.addEventListener("dragleave", () => root.classList.remove("is-drop"));
  root.addEventListener("drop", (e) => {
    e.preventDefault();
    root.classList.remove("is-drop");
    addFiles([...e.dataTransfer.files]);
  });

  let rec = null, recTimer = null;
  recBtn.addEventListener("click", async () => {
    if (rec) { rec.stop(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { say("Recording isn't supported in this browser."); return; }
    wake();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      say("No microphone access.");
      return;
    }
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      clearInterval(recTimer);
      stream.getTracks().forEach((t) => t.stop());
      rec = null;
      recBtn.textContent = "Record sample";
      recBtn.classList.remove("is-rec");
      const blob = new Blob(chunks, { type: chunks[0] ? chunks[0].type : "audio/webm" });
      const name = `Recording ${++recordings}`;
      enqueue(async () => addAudio(await blob.arrayBuffer(), name));
    };
    rec.start();
    const t0 = Date.now();
    recBtn.classList.add("is-rec");
    const tick = () => {
      const s = (Date.now() - t0) / 1000;
      recBtn.textContent = `Stop (${s.toFixed(1)} s)`;
      if (s >= 6 && rec) rec.stop();
    };
    tick();
    recTimer = setInterval(tick, 100);
  });

  // ---------- recording the output ----------
  let take = null;
  function onPort(e) {
    const m = e.data;
    if (m.type === "meter") meter = m;
    else if (m.type === "rec" && take) {
      take.push(m.data);
      if (m.done) finishTake();
    }
  }
  takeBtn.addEventListener("click", async () => {
    await wake();
    if (!node) return;
    if (take) { post({ type: "record", on: false }); takeBtn.disabled = true; return; }
    take = [];
    takeLink.hidden = true;
    post({ type: "record", on: true });
    takeBtn.textContent = "Stop recording";
    takeBtn.classList.add("is-rec");
  });
  function finishTake() {
    const len = take.reduce((s, c) => s + c.length, 0); // interleaved left/right samples
    const wav = new DataView(new ArrayBuffer(44 + len * 2));
    const str = (o, s) => [...s].forEach((c, i) => wav.setUint8(o + i, c.charCodeAt(0)));
    const sr = ctx.sampleRate;
    str(0, "RIFF"); wav.setUint32(4, 36 + len * 2, true); str(8, "WAVE"); str(12, "fmt ");
    wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 2, true);
    wav.setUint32(24, sr, true); wav.setUint32(28, sr * 4, true); wav.setUint16(32, 4, true); wav.setUint16(34, 16, true);
    str(36, "data"); wav.setUint32(40, len * 2, true);
    let o = 44;
    for (const c of take) for (let i = 0; i < c.length; i++, o += 2) wav.setInt16(o, Math.max(-1, Math.min(1, c[i])) * 32767, true);
    if (takeLink.href) URL.revokeObjectURL(takeLink.href);
    takeLink.href = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
    takeLink.textContent = `Download WAV (${(len / 2 / sr).toFixed(1)} s)`;
    takeLink.hidden = false;
    take = null;
    takeBtn.disabled = false;
    takeBtn.textContent = "Record output";
    takeBtn.classList.remove("is-rec");
  }

  // ---------- MIDI ----------
  midiBtn.addEventListener("click", async () => {
    if (!navigator.requestMIDIAccess) { say("This browser doesn't support MIDI. Chrome and Edge do."); return; }
    try {
      const access = await navigator.requestMIDIAccess();
      const hook = () => {
        const names = [];
        access.inputs.forEach((input) => { input.onmidimessage = onMidi; names.push(input.name); });
        midiBtn.textContent = names.length ? `MIDI: ${names[0]}${names.length > 1 ? ` +${names.length - 1}` : ""}` : "MIDI: no device";
      };
      access.onstatechange = hook;
      hook();
      wake();
    } catch {
      say("MIDI access was blocked.");
    }
  });
  function onMidi(e) {
    const [st, d1, d2] = e.data, cmd = st & 0xf0;
    if (cmd === 0x90 && d2 > 0) noteOn("m" + d1, d1, d2);
    else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) noteOff("m" + d1);
    else if (cmd === 0xb0 && d1 === 64) setPedal(d2 >= 64);
    else if (cmd === 0xe0) { params.bend = (((d2 << 7) | d1) - 8192) / 8192 * 2; post({ type: "param", name: "bend", value: params.bend }); }
    else if (cmd === 0xb0 && d1 === 1) { params.vibrato = d2 / 127; post({ type: "param", name: "vibrato", value: params.vibrato }); } // mod wheel: vibrato
    else if (cmd === 0xb0 && (d1 === 120 || d1 === 123)) { post({ type: "panic" }); held.clear(); sustained.clear(); keyEls.forEach((k) => k.classList.remove("is-down")); }
  }

  // ---------- controls ----------
  const log = (lo, hi) => (v) => lo * Math.pow(hi / lo, v);
  const CONTROLS = {
    limit: { value: (v) => v, show: (v) => String(v) },
    attack: { value: (v) => log(0.003, 2)(v / 100), show: (x) => (x < 1 ? `${Math.round(x * 1000)} ms` : `${x.toFixed(2)} s`) },
    release: { value: (v) => log(0.05, 5)(v / 100), show: (x) => (x < 1 ? `${Math.round(x * 1000)} ms` : `${x.toFixed(2)} s`) },
    bright: { value: (v) => (v / 100) * 0.8, show: (x, v) => (v > 0 ? `+${v}` : String(v)) },
    stretch: { value: (v) => (v / 100) ** 2 * 0.004, show: (x, v) => String(v) },
    speed: { value: (v) => Math.pow(4, v / 100), show: (x) => `${x.toFixed(2)}\u00d7` },
    noise: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    width: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    formant: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    room: { value: (v) => v / 100, show: (x, v) => (v ? `${v}%` : "Off") },
    glide: { value: (v) => (v > 0 ? 0.01 * Math.pow(100, (v - 1) / 99) : 0), show: (x) => (x === 0 ? "Off" : x < 1 ? `${Math.round(x * 1000)} ms` : `${x.toFixed(2)} s`) },
    morph: { value: (v) => v / 100, show: (x, v) => `${v}%` },
  };
  $$("[data-synth-param]").forEach((input) => {
    const name = input.dataset.synthParam, c = CONTROLS[name], out = input.parentElement.querySelector("output");
    const apply = () => {
      const v = +input.value, x = c.value(v);
      if (out) out.textContent = c.show(x, v);
      if (name === "morph") { morphValue = x; post({ type: "morph", value: x }); return; }
      params[name] = x;
      post({ type: "param", name, value: x });
      if (name === "limit") drawMap();
    };
    input.addEventListener("input", apply);
    apply();
  });
  $("[data-synth-freeze]").addEventListener("change", (e) => { params.freeze = e.target.checked; post({ type: "param", name: "freeze", value: params.freeze }); });
  $$("[data-synth-oct]").forEach((b) => b.addEventListener("click", () => shiftOctave(+b.dataset.synthOct)));
  function shiftOctave(d) {
    baseNote = Math.max(24, Math.min(96, baseNote + 12 * d));
    octOut.textContent = noteName(baseNote);
    labelKeys();
  }
  $$("[data-synth-view]").forEach((b) => b.addEventListener("click", () => {
    view = b.dataset.synthView;
    $$("[data-synth-view]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    drawMap();
  }));

  // ---------- on-screen keyboard ----------
  const LETTERS = ["A", "W", "S", "E", "D", "F", "T", "G", "Y", "H", "U", "J", "K"];
  const BLACK = new Set([1, 3, 6, 8, 10]);
  const keyEls = [];
  for (let i = 0; i <= 24; i++) {
    const k = document.createElement("button");
    k.type = "button";
    k.className = "synth__key" + (BLACK.has(i % 12) ? " synth__key--black" : "") + (i > 12 ? " synth__key--hi" : "");
    k.dataset.offset = i;
    k.tabIndex = -1;
    k.innerHTML = `<span class="synth__key-label">${i < LETTERS.length ? LETTERS[i] : ""}</span>`;
    keysEl.append(k);
    keyEls.push(k);
  }
  let whites = 0;
  keyEls.forEach((k, i) => {
    k.style.setProperty("--w", whites);
    if (!BLACK.has(i % 12)) whites++;
  });
  keysEl.style.setProperty("--whites", whites);
  function labelKeys() {
    keyEls.forEach((k, i) => {
      const note = baseNote + i;
      const isRoot = !!inst && !inst.zonesB && inst.zones.length > 1 && inst.zones.some((z) => z.root === note);
      k.setAttribute("aria-label", noteName(note) + (isRoot ? " (sample)" : ""));
      k.classList.toggle("is-root", isRoot);
      k.classList.toggle("is-down", [...held.values(), ...sustained].includes(note));
    });
  }
  function paintKey(note, on) {
    const k = keyEls[note - baseNote];
    if (k) k.classList.toggle("is-down", on);
  }
  const velocityAt = (k, y) => {
    const r = k.getBoundingClientRect();
    return Math.round(55 + 72 * Math.min(1, Math.max(0, (y - r.top) / r.height)));
  };
  keysEl.addEventListener("pointerdown", (e) => {
    const k = e.target.closest(".synth__key");
    if (!k) return;
    e.preventDefault();
    keysEl.setPointerCapture(e.pointerId);
    noteOn("p" + e.pointerId, baseNote + +k.dataset.offset, velocityAt(k, e.clientY));
  });
  keysEl.addEventListener("pointermove", (e) => {
    const src = "p" + e.pointerId;
    if (!held.has(src)) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const k = el && el.closest(".synth__key");
    if (!k || !keysEl.contains(k)) return;
    const note = baseNote + +k.dataset.offset;
    if (note !== held.get(src)) { noteOff(src); noteOn(src, note, velocityAt(k, e.clientY)); }
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => keysEl.addEventListener(t, (e) => noteOff("p" + e.pointerId)));

  // ---------- computer keyboard ----------
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) && el.type !== "range" && el.type !== "checkbox";
  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    const key = e.key.toUpperCase();
    if (key === "Z" || key === "X") { shiftOctave(key === "Z" ? -1 : 1); return; }
    const i = LETTERS.indexOf(key);
    if (i < 0) return;
    e.preventDefault();
    noteOn("k" + key, baseNote + i, 100);
  });
  document.addEventListener("keyup", (e) => noteOff("k" + e.key.toUpperCase()));
  window.addEventListener("blur", () => [...held.keys()].forEach(noteOff));

  // ---------- displays ----------
  const css = getComputedStyle(root);
  const color = (v, fb) => css.getPropertyValue(v).trim() || fb;
  const SIGNAL = color("--signal", "#ffd900"), FG = color("--fg", "#f2f2f2"), MUTED = color("--muted", "#a7abc0");
  const shown = new Float32Array(128);
  const rgb = (c) => {
    const m = c.match(/^#([0-9a-f]{6})$/i);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    const n = c.match(/\d+/g);
    return n ? n.slice(0, 3).map(Number) : [255, 217, 0];
  };
  // Light-spectrum colours: x from 0 (red) through orange, yellow, green and blue to 1 (violet).
  const SPEC = Array.from({ length: 256 }, (_, i) => {
    const h = (270 * i) / 255 / 60, c = 1, x = c * (1 - Math.abs((h % 2) - 1));
    const [r, g, b] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : [x, 0, c];
    return [Math.round(255 * r), Math.round(255 * g), Math.round(255 * b)];
  });
  const specAt = (x) => SPEC[Math.max(0, Math.min(255, Math.round(x * 255)))];
  const specCss = (x) => { const [r, g, b] = specAt(x); return `rgb(${r},${g},${b})`; };
  // partial k (0-based) of P on a log scale, so each octave of partials gets its own colour
  const hueK = (k, P) => Math.log2(k + 1) / Math.log2(P);
  function fit(c) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }
  function shownZone() {
    if (!inst || !inst.zones.length) return null;
    if (inst.zonesB && morphValue > 0.5) return inst.zonesB[nearest(inst.zonesB, baseNote + 12)];
    return inst.zones[mapZone];
  }
  function drawMap() {
    const zone = shownZone();
    $$("[data-synth-view='spectrogram']").forEach((b) => { b.disabled = !(zone && zone.spec); });
    mapFor = zone;
    if (!zone) { mapImage = null; return; }
    if (view === "spectrogram" && zone.spec) { mapImage = drawSpectrogram(zone); return; }
    // partials over time: x = row, y = partial (1 at the bottom), brightness = cube root of amp
    const { rows, partials: P, amps } = zone;
    const off = document.createElement("canvas");
    off.width = rows; off.height = P;
    const g = off.getContext("2d"), img = g.createImageData(rows, P);
    for (let r = 0; r < rows; r++) for (let k = 0; k < P; k++) {
      const o = ((P - 1 - k) * rows + r) * 4;
      const sig = specAt(hueK(k, P));
      img.data[o] = sig[0]; img.data[o + 1] = sig[1]; img.data[o + 2] = sig[2];
      img.data[o + 3] = Math.round(255 * Math.min(1, Math.cbrt(amps[r * P + k]) * 1.15) * (k >= params.limit ? 0.18 : 1));
    }
    g.putImageData(img, 0, 0);
    mapImage = off;
  }
  function drawSpectrogram(z) {
    const { cols, rows, maxHz, seconds, data } = z.spec;
    const W = 800, H = 320;
    const off = document.createElement("canvas");
    off.width = W; off.height = H;
    const g = off.getContext("2d");
    const raw = document.createElement("canvas");
    raw.width = cols; raw.height = rows;
    const rg = raw.getContext("2d"), img = rg.createImageData(cols, rows);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const o = ((rows - 1 - r) * cols + c) * 4, v = data[c * rows + r];
      const fg = specAt(Math.log2(1 + (15 * r) / (rows - 1)) / 4); // colour by frequency (log), low = red
      img.data[o] = fg[0]; img.data[o + 1] = fg[1]; img.data[o + 2] = fg[2]; img.data[o + 3] = Math.round(v * 0.75);
    }
    rg.putImageData(img, 0, 0);
    g.drawImage(raw, 0, 0, W, H);
    // tracked partials on top
    g.lineWidth = 1.5;
    g.globalAlpha = 0.85;
    const P = z.partials, step = Math.max(1, Math.floor(z.rows / 400));
    for (let k = 0; k < Math.min(P, params.limit); k++) {
      let drawing = false;
      g.strokeStyle = specCss(hueK(k, P));
      g.beginPath();
      for (let r = 0; r < z.rows; r += step) {
        const a = z.amps[r * P + k];
        const x = ((r * z.rowMs) / 1000 / seconds) * W, y = H - ((z.ratios[r * P + k] * z.f0) / maxHz) * H;
        if (a > 0.01 && y > 0) { if (drawing) g.lineTo(x, y); else g.moveTo(x, y); drawing = true; } else drawing = false;
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    return off;
  }
  function frame() {
    requestAnimationFrame(frame);
    fit(barsCanvas);
    const b = barsCanvas.getContext("2d"), W = barsCanvas.width, H = barsCanvas.height;
    b.clearRect(0, 0, W, H);
    const P = inst && inst.zones.concat(inst.zonesB || []).some((z) => z.partials > 64) ? 128 : 64;
    const gap = Math.max(1, (W / P) * 0.18), bw = W / P - gap;
    for (let k = 0; k < P; k++) {
      const a = meter && meter.amps[k] ? meter.amps[k] : 0;
      const target = a > 0 ? Math.max(0, 1 + (20 * Math.log10(a * 4)) / 60) : 0; // 60 dB scale
      shown[k] = target > shown[k] ? target : shown[k] * 0.9;
      const h = shown[k] * (H - 2), on = k < params.limit;
      b.fillStyle = on ? specCss(hueK(k, P)) : MUTED;
      b.globalAlpha = on ? 1 : 0.25;
      b.fillRect(k * (bw + gap) + gap / 2, H - h, bw, h);
      if (!on) b.fillRect(k * (bw + gap) + gap / 2, H - 2, bw, 2);
    }
    b.globalAlpha = 1;
    fit(mapCanvas);
    const m = mapCanvas.getContext("2d"), MW = mapCanvas.width, MH = mapCanvas.height;
    m.clearRect(0, 0, MW, MH);
    const zone = shownZone();
    if (zone !== mapFor) drawMap();
    if (!mapImage || !zone) return;
    m.imageSmoothingEnabled = true;
    m.drawImage(mapImage, 0, 0, MW, MH);
    const len = view === "spectrogram" && zone.spec ? zone.spec.seconds : (zone.rows * zone.rowMs) / 1000;
    if (zone.loop) {
      m.fillStyle = FG;
      m.globalAlpha = 0.08;
      const x0 = ((zone.loop[0] * zone.rowMs) / 1000 / len) * MW, x1 = ((zone.loop[1] * zone.rowMs) / 1000 / len) * MW;
      m.fillRect(x0, 0, x1 - x0, MH);
      m.globalAlpha = 1;
    }
    if (meter && meter.pos >= 0 && meter.voices) {
      m.fillStyle = FG;
      const x = ((meter.pos * zone.rows * zone.rowMs) / 1000 / len) * MW;
      m.fillRect(Math.min(MW - 2, x), 0, Math.max(1, MW / 300), MH);
    }
  }
  requestAnimationFrame(frame);

  labelKeys();
  fillMorphOptions();
  restore();
  select("cello");
  root.classList.add("is-ready");
});
