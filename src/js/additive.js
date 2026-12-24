// Playable additive synth on /music/additive-resynthesis/. Presets come from the
// MUS 4460 analyzer (public/synth/presets); uploads and mic recordings are analyzed
// in the browser (public/synth/analyze.js in a worker) and never leave the computer.
document.querySelectorAll("[data-synth]").forEach((root) => {
  const base = root.dataset.synth;
  const $ = (s) => root.querySelector(s);
  const status = $("[data-synth-status]");
  const info = $("[data-synth-info]");
  const barsCanvas = $("[data-synth-bars]");
  const mapCanvas = $("[data-synth-map]");
  const limitIn = $("[data-synth-limit]");
  const limitOut = $("[data-synth-limit-out]");
  const octOut = $("[data-synth-oct-out]");
  const keysEl = $("[data-synth-keys]");
  const fileIn = $("[data-synth-file]");
  const recBtn = $("[data-synth-record]");
  const yoursBtn = $("[data-synth-preset='yours']");
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const noteName = (n) => NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
  const say = (t) => { status.textContent = t; };

  let ctx = null, node = null, ready = null;
  let inst = null, yours = null, baseNote = 60, limit = 64;
  const held = new Map(); // source -> note
  const cache = {};

  // ---------- audio ----------
  function audio() {
    if (ready) return ready;
    if (!window.AudioContext || !window.AudioWorkletNode) {
      say("Your browser can't run the synth (it needs Web Audio worklets). Try a recent Chrome, Firefox or Safari.");
      return (ready = Promise.reject(new Error("no worklet")));
    }
    ctx = new AudioContext({ latencyHint: "interactive" });
    ready = ctx.audioWorklet.addModule(base + "synth-worklet.js").then(() => {
      node = new AudioWorkletNode(ctx, "additive-synth", { outputChannelCount: [2] });
      node.connect(ctx.destination);
      node.port.onmessage = (e) => { if (e.data.type === "meter") meter = e.data; };
      node.port.postMessage({ type: "limit", value: limit });
      if (inst) send(inst);
    });
    return ready;
  }
  const wake = () => audio().then(() => ctx.state === "suspended" && ctx.resume()).catch(() => {});
  const send = (i) => node && node.port.postMessage({ type: "instrument", inst: { amps: i.amps, ratios: i.ratios, rows: i.rows, partials: i.partials, rowMs: i.rowMs, gain: i.gain, loop: i.loop } });

  function noteOn(src, note, velocity = 100) {
    wake().then(() => {
      // skip if the key was already let go while the audio was starting up
      if (!node || !inst || held.get(src) !== note) return;
      node.port.postMessage({ type: "on", note, velocity });
    });
    held.set(src, note);
    paintKey(note, true);
  }
  function noteOff(src) {
    const note = held.get(src);
    if (note === undefined) return;
    held.delete(src);
    if (node) node.port.postMessage({ type: "off", note });
    if (![...held.values()].includes(note)) paintKey(note, false);
  }

  // ---------- instruments ----------
  function parsePreset(buf) {
    const dv = new DataView(buf);
    const hlen = dv.getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hlen)));
    const n = head.rows * head.partials;
    let off = 8 + hlen;
    const q = new Uint8Array(buf, off, n);
    off += n + (n % 2);
    const r = new Int16Array(buf.slice(off, off + n * 2));
    const amps = new Float32Array(n), ratios = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = q[i] / 255;
      amps[i] = a * a * a;
      ratios[i] = (i % head.partials) + 1 + r[i] / 1000;
    }
    return { ...head, amps, ratios };
  }

  function use(i, label) {
    inst = i;
    baseNote = Math.max(24, Math.min(84, 12 * Math.floor(i.root / 12)));
    send(i);
    octOut.textContent = noteName(baseNote);
    labelKeys();
    drawMap();
    const secs = (i.rows * i.rowMs) / 1000;
    info.textContent = `${label} \u00b7 ${noteName(i.root)} (${i.f0.toFixed(1)} Hz) \u00b7 ${secs.toFixed(1)} s \u00b7 ${i.loop ? "loops while held" : "plays once"}${i.B ? ` \u00b7 stretch B ${i.B.toExponential(1)}` : ""}`;
  }

  async function loadPreset(id, label) {
    root.querySelectorAll("[data-synth-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.synthPreset === id)));
    if (id === "yours") { if (yours) use(yours, "Your sound"); return; }
    try {
      if (!cache[id]) {
        say(`Loading ${label}\u2026`);
        const res = await fetch(`${base}presets/${id}.bin`);
        if (!res.ok) throw new Error(res.status);
        cache[id] = parsePreset(await res.arrayBuffer());
      }
      use(cache[id], label);
      say(matchMedia("(hover: none)").matches
        ? "Tap the keys below. Lower on a key plays louder."
        : "Play with your computer keys (A W S E D F T G Y H U J K, Z/X for octave) or the keys below.");
    } catch {
      say(`Couldn't load ${label}.`);
    }
  }
  root.querySelectorAll("[data-synth-preset]").forEach((b) => b.addEventListener("click", () => { wake(); loadPreset(b.dataset.synthPreset, b.textContent.trim()); }));

  // ---------- analysis of uploads and recordings ----------
  let worker = null;
  async function analyzeBuffer(arrayBuf, label) {
    await wake().catch(() => {});
    const decodeCtx = ctx || new AudioContext();
    let decoded;
    try {
      decoded = await decodeCtx.decodeAudioData(arrayBuf);
    } catch {
      say("Couldn't read that file. Try a WAV, MP3, M4A or OGG of a single note.");
      return;
    }
    // Mono like librosa: the average of the channels.
    const n = decoded.length, mono = new Float32Array(n);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const d = decoded.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += d[i] / decoded.numberOfChannels;
    }
    worker = worker || new Worker(base + "analyze-worker.js");
    root.classList.add("is-busy");
    say(`Analyzing ${label}\u2026`);
    const t0 = performance.now();
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === "progress") say(`Analyzing ${label}: ${m.msg.toLowerCase()}\u2026`);
      else {
        root.classList.remove("is-busy");
        if (m.type === "error") { say(m.msg); return; }
        yours = m.result;
        yoursBtn.hidden = false;
        loadPreset("yours");
        say(`Done in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${label} is now 64 sine waves. Play it!`);
      }
    };
    worker.postMessage({ samples: mono, sr: decoded.sampleRate }, [mono.buffer]);
  }

  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0];
    if (!f) return;
    if (f.size > 40e6) { say("That file is too big. Use a short clip of one note."); return; }
    analyzeBuffer(await f.arrayBuffer(), `\u201c${f.name}\u201d`);
    fileIn.value = "";
  });

  // Drag and drop onto the synth
  root.addEventListener("dragover", (e) => { e.preventDefault(); root.classList.add("is-drop"); });
  root.addEventListener("dragleave", () => root.classList.remove("is-drop"));
  root.addEventListener("drop", async (e) => {
    e.preventDefault();
    root.classList.remove("is-drop");
    const f = e.dataTransfer.files[0];
    if (f) analyzeBuffer(await f.arrayBuffer(), `\u201c${f.name}\u201d`);
  });

  let rec = null, recTimer = null;
  recBtn.addEventListener("click", async () => {
    if (rec) { rec.stop(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { say("Recording isn't supported in this browser. Upload a file instead."); return; }
    wake();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      say("No microphone access. Allow it in your browser, or upload a file instead.");
      return;
    }
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      clearInterval(recTimer);
      stream.getTracks().forEach((t) => t.stop());
      rec = null;
      recBtn.textContent = "Record";
      recBtn.classList.remove("is-rec");
      const blob = new Blob(chunks, { type: chunks[0] ? chunks[0].type : "audio/webm" });
      analyzeBuffer(await blob.arrayBuffer(), "your recording");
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
    say("Recording: sing, hum or play one steady note, then press Stop (max 6 s).");
  });

  // ---------- controls ----------
  limitIn.addEventListener("input", () => {
    limit = +limitIn.value;
    limitOut.textContent = limit;
    if (node) node.port.postMessage({ type: "limit", value: limit });
    drawMap();
  });
  root.querySelectorAll("[data-synth-oct]").forEach((b) => b.addEventListener("click", () => shiftOctave(+b.dataset.synthOct)));
  function shiftOctave(d) {
    baseNote = Math.max(24, Math.min(96, baseNote + 12 * d));
    octOut.textContent = noteName(baseNote);
    labelKeys();
  }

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
  // place black keys between whites
  let whites = 0;
  keyEls.forEach((k, i) => {
    if (BLACK.has(i % 12)) k.style.setProperty("--w", whites);
    else { k.style.setProperty("--w", whites); whites++; }
  });
  keysEl.style.setProperty("--whites", whites);
  function labelKeys() {
    keyEls.forEach((k, i) => k.setAttribute("aria-label", noteName(baseNote + i)));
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
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) && el.type !== "range";
  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    const key = e.key.toUpperCase();
    if (key === "Z" || key === "X") { shiftOctave(key === "Z" ? -1 : 1); return; }
    const i = LETTERS.indexOf(key);
    if (i < 0) return;
    if (!inst) loadPreset("cello", "Cello");
    e.preventDefault();
    noteOn("k" + key, baseNote + i, 100);
  });
  document.addEventListener("keyup", (e) => noteOff("k" + e.key.toUpperCase()));
  window.addEventListener("blur", () => [...held.keys()].forEach(noteOff));

  // ---------- displays ----------
  const css = getComputedStyle(root);
  const color = (v, fb) => (css.getPropertyValue(v).trim() || fb);
  const SIGNAL = color("--signal", "#ffd900"), FG = color("--fg", "#f2f2f2"), MUTED = color("--muted", "#a7abc0");
  let meter = null;
  const shown = new Float32Array(64);
  let mapImage = null;

  function fit(c) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; return true; }
    return false;
  }

  function drawMap() {
    if (!inst) return;
    // partials-over-time image: x = row, y = partial (1 at the bottom), brightness = cube root of amp
    const { rows, partials: P, amps } = inst;
    const off = document.createElement("canvas");
    off.width = rows; off.height = P;
    const g = off.getContext("2d"), img = g.createImageData(rows, P);
    const sig = hexRgb(SIGNAL);
    for (let r = 0; r < rows; r++) for (let k = 0; k < P; k++) {
      const v = Math.cbrt(amps[r * P + k]);
      const dim = k >= limit ? 0.18 : 1;
      const o = ((P - 1 - k) * rows + r) * 4;
      img.data[o] = sig[0]; img.data[o + 1] = sig[1]; img.data[o + 2] = sig[2];
      img.data[o + 3] = Math.round(255 * Math.min(1, v * 1.15) * dim);
    }
    g.putImageData(img, 0, 0);
    mapImage = off;
  }
  function hexRgb(c) {
    const m = c.match(/^#([0-9a-f]{6})$/i);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    const n = c.match(/\d+/g);
    return n ? n.slice(0, 3).map(Number) : [255, 217, 0];
  }

  function frame() {
    requestAnimationFrame(frame);
    if (!root.isConnected) return;
    // live bars
    fit(barsCanvas);
    const b = barsCanvas.getContext("2d"), W = barsCanvas.width, H = barsCanvas.height;
    b.clearRect(0, 0, W, H);
    const P = 64, gap = Math.max(1, W / P * 0.18), bw = W / P - gap;
    for (let k = 0; k < P; k++) {
      const a = meter && meter.amps[k] ? meter.amps[k] : 0;
      // dB scale over 60 dB so quiet partials still show
      const target = a > 0 ? Math.max(0, 1 + (20 * Math.log10(a)) / 60) : 0;
      shown[k] = target > shown[k] ? target : shown[k] * 0.9;
      const h = shown[k] * (H - 2);
      b.fillStyle = k < limit ? SIGNAL : MUTED;
      b.globalAlpha = k < limit ? 1 : 0.25;
      b.fillRect(k * (bw + gap) + gap / 2, H - h, bw, h);
      if (k >= limit) { b.globalAlpha = 0.25; b.fillRect(k * (bw + gap) + gap / 2, H - 2, bw, 2); }
    }
    b.globalAlpha = 1;
    // map + playhead
    fit(mapCanvas);
    const m = mapCanvas.getContext("2d"), MW = mapCanvas.width, MH = mapCanvas.height;
    m.clearRect(0, 0, MW, MH);
    if (mapImage) {
      m.imageSmoothingEnabled = true;
      m.drawImage(mapImage, 0, 0, MW, MH);
      if (inst.loop) {
        m.fillStyle = FG;
        m.globalAlpha = 0.08;
        const x0 = (inst.loop[0] / inst.rows) * MW, x1 = (inst.loop[1] / inst.rows) * MW;
        m.fillRect(x0, 0, x1 - x0, MH);
        m.globalAlpha = 1;
      }
      if (meter && meter.pos >= 0 && meter.voices) {
        m.fillStyle = FG;
        m.fillRect(Math.min(MW - 2, meter.pos * MW), 0, Math.max(1, MW / 300), MH);
      }
    }
  }
  requestAnimationFrame(frame);

  labelKeys();
  loadPreset("cello", "Cello");
  root.classList.add("is-ready");
});
