// Playable additive synth on /music/additive-resynthesis/. Presets come from the
// MUS 4460 analyzer (public/synth/presets); uploads and mic recordings are analyzed
// in the browser (public/synth/analyze.js in a worker) and never leave the computer.
// the computer keyboard plays the Resynth last clicked, when there are several
let resynthActive = null;
function initResynth(root, NAME = "Resynth") {
  if (!resynthActive) resynthActive = root;
  root.addEventListener("pointerdown", () => { resynthActive = root; }, true);
  const mine = () => resynthActive === root;
  let here = true; // its undo answers Cmd/Ctrl+Z only when it was the last thing clicked
  document.addEventListener("pointerdown", (e) => { here = root.contains(e.target); }, true);
  const base = root.dataset.synth;
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const status = $("[data-synth-status]");
  const savedEl = $("[data-synth-saved]"), nameIn = $("[data-synth-name]"), delBtn = $("[data-synth-delete]");
  const barsCanvas = $("[data-synth-bars]");
  const mapCanvas = $("[data-synth-map]");
  const octOut = $("[data-synth-oct-out]");
  const keysEl = $("[data-synth-keys]");
  const fileIn = $("[data-synth-file]");
  const recBtn = $("[data-synth-record]");
  const midiBtn = $("[data-set-midi]");
  const takeBtn = $("[data-synth-take]");
  const takeLink = $("[data-synth-download]");
  const yoursBtn = $("[data-synth-preset='yours']");
  const buildEl = $("[data-synth-build]");
  const zonesEl = $("[data-synth-zones]");
  const morphPanel = $("[data-synth-morph-panel]");
  const morphB = $("[data-synth-morph-b]");
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const PRESETS = $$("[data-synth-preset]").filter((b) => !["yours", "morph"].includes(b.dataset.synthPreset)).map((b) => [b.dataset.synthPreset, b.textContent.trim()]);
  const noteName = (n) => NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
  const say = (t) => { status.textContent = t; };
  // a message with small actions after it, in the status line (fixed height, so nothing moves)
  function sayWith(text, actions) {
    status.replaceChildren(text, ...actions.flatMap(([label, fn]) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "synth__act"; b.textContent = label;
      b.addEventListener("click", () => { fn(); });
      return [" \u00b7 ", b];
    }));
  }

  // ---------- settings (remembered in this browser) ----------
  const settings = { out: "", in: "", midiIn: "all", midiCh: 0, midiOut: "", cc: { 1: "vibrato" }, mpe: false, keys: true, screens: true, labels: true, qwerty: true, zones: false, meter: true };
  try { Object.assign(settings, JSON.parse(localStorage.getItem("resynth-settings") || "{}")); } catch {}
  const saveSettings = () => { try { localStorage.setItem("resynth-settings", JSON.stringify(settings)); } catch {} };
  const setPanel = $("[data-synth-settings-panel]"), setBtn = $("[data-synth-settings]");
  const sel = (k) => $(`[data-set="${k}"]`);
  function applyDisplay() {
    root.classList.toggle("no-keys", !settings.keys);
    root.classList.toggle("no-screens", !settings.screens);
    root.classList.toggle("no-labels", !settings.labels);
    root.classList.toggle("no-meter", !settings.meter);
  }
  const opt = (v, t) => new Option(t, v);
  async function fillAudioSelects() {
    const devs = navigator.mediaDevices && navigator.mediaDevices.enumerateDevices ? await navigator.mediaDevices.enumerateDevices() : [];
    const outs = devs.filter((d) => d.kind === "audiooutput"), ins = devs.filter((d) => d.kind === "audioinput");
    const canOut = typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype;
    sel("out").replaceChildren(opt("", canOut ? "Default" : "Default (this browser can't switch)"), ...(canOut ? outs.filter((d) => d.deviceId !== "default").map((d, i) => opt(d.deviceId, d.label || `Output ${i + 1}`)) : []));
    sel("out").disabled = !canOut;
    sel("in").replaceChildren(opt("", "Default"), ...ins.filter((d) => d.deviceId !== "default").map((d, i) => opt(d.deviceId, d.label || `Input ${i + 1}`)));
    sel("out").value = settings.out; if (sel("out").value !== settings.out) sel("out").value = "";
    sel("in").value = settings.in; if (sel("in").value !== settings.in) sel("in").value = "";
  }
  function fillMidiSelects() {
    const ins = midi ? [...midi.inputs.values()] : [], outs = midi ? [...midi.outputs.values()] : [];
    sel("midiIn").replaceChildren(opt("all", midi ? "All inputs" : "Not connected"), ...ins.map((d) => opt(d.id, d.name)));
    sel("midiOut").replaceChildren(opt("", "None"), ...outs.map((d) => opt(d.id, d.name)));
    sel("midiIn").value = settings.midiIn; if (sel("midiIn").value !== settings.midiIn) sel("midiIn").value = "all";
    sel("midiOut").value = settings.midiOut; if (sel("midiOut").value !== settings.midiOut) sel("midiOut").value = "";
  }
  sel("midiCh").replaceChildren(opt("0", "All"), ...Array.from({ length: 16 }, (_, i) => opt(String(i + 1), String(i + 1))));
  sel("midiCh").value = String(settings.midiCh);
  ["keys", "screens", "labels", "qwerty", "zones", "meter", "mpe"].forEach((k) => { sel(k).checked = !!settings[k]; });
  setBtn.addEventListener("click", async () => {
    const open = setPanel.hidden;
    setPanel.hidden = !open;
    setBtn.setAttribute("aria-expanded", String(open));
    if (open) { await fillAudioSelects(); fillMidiSelects(); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !setPanel.hidden) setBtn.click(); });
  $("[data-set-names]").addEventListener("click", async () => {
    // browsers only reveal device names after microphone permission
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); } catch {}
    fillAudioSelects();
  });
  setPanel.addEventListener("change", async (e) => {
    const k = e.target.dataset.set;
    if (!k) return;
    settings[k] = e.target.type === "checkbox" ? e.target.checked : k === "midiCh" ? +e.target.value : e.target.value;
    saveSettings();
    if (k === "out") await applyOutput();
    if (k === "midiIn") hookMidi();
    if (["keys", "screens", "labels", "meter"].includes(k)) applyDisplay();
    if (k === "zones") { root.classList.toggle("zone-colors", settings.zones); labelKeys(); renderZones(); }
  });
  async function applyOutput() {
    if (!ctx || !ctx.setSinkId) return;
    try { await ctx.setSinkId(settings.out || ""); } catch { say("Couldn't switch the output."); }
  }
  applyDisplay();
  root.classList.toggle("zone-colors", settings.zones);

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
  let ctx = null, node = null, ready = null, scopes = null, outNode = null;
  const params = { volume: 0.8, attack: 0.003, release: 0.25, speed: 1, oneshot: false, noise: 1, limit: 128, bright: 0, stretch: 0, glide: 0, width: 1, room: 0, formant: 1, vibrato: 0, bend: 0, oddeven: 0, damp: 0, ens: 0, shift: 0, vowel: 1, cutoff: 0, res: 0, scan: -1 };
  let morphValue = 0.5;
  function audio() {
    if (ready) return ready;
    if (!window.AudioContext || !window.AudioWorkletNode) {
      say("This browser can't run the synth. It needs Web Audio worklets (recent Chrome, Firefox or Safari).");
      return (ready = Promise.reject(new Error("no worklet")));
    }
    // the page's shared AudioContext (src/js/audio-core.js): Resynth's output is published as a
    // source for the other instruments and the patch bay, and plays into the shared master
    ctx = AudioCore.ctx();
    ready = ctx.audioWorklet.addModule(base + "synth-worklet.js").then(() => {
      node = new AudioWorkletNode(ctx, "additive-synth", { outputChannelCount: [2] });
      outNode = ctx.createGain();
      node.connect(outNode);
      AudioCore.register(NAME, { out: outNode });
      const split = ctx.createChannelSplitter(2);
      node.connect(split);
      scopes = [0, 1].map((c) => { const a = ctx.createAnalyser(); a.fftSize = 2048; split.connect(a, c); return a; });
      node.port.onmessage = onPort;
      for (const [name, value] of Object.entries(params)) post({ type: "param", name, value });
      post({ type: "morph", value: morphValue });
      if (inst) send();
      if (settings.out) applyOutput();
    });
    return ready;
  }
  const wake = () => audio().then(() => ctx.state === "suspended" && ctx.resume()).catch(() => {});
  const post = (m) => node && node.port.postMessage(m);
  // Looping: the Loop button (auto / on / off), then each sample's own toggle, else the loop the
  // analyzer found. Samples without one get a loop over the steadiest part of the sound.
  let loopMode = "auto";
  function fallbackLoop(z) {
    if (z._fb !== undefined) return z._fb;
    const P = z.partials, lv = new Float64Array(z.rows);
    let mx = -Infinity;
    for (let r = 0; r < z.rows; r++) { let e = 0; for (let k = 0; k < P; k++) e += z.amps[r * P + k] ** 2; lv[r] = 10 * Math.log10(e + 1e-12); mx = Math.max(mx, lv[r]); }
    let a = -1, b = -1;
    for (let r = 0; r < z.rows; r++) if (lv[r] >= mx - 12) { if (a < 0) a = r; b = r; }
    let loop = null;
    if (b - a >= 20) loop = [a + Math.floor((b - a) / 4), b - Math.floor((b - a) / 4)];
    else if (z.rows >= 40) loop = [Math.floor(z.rows * 0.3), Math.floor(z.rows * 0.7)];
    return (z._fb = loop);
  }
  function loopOf(z) {
    if (loopMode === "off") return null;
    const on = loopMode === "on" || (z.loopOn === undefined ? !!z.loop : z.loopOn);
    return on ? z.loop || fallbackLoop(z) : null;
  }
  // Takes on the same note are organised automatically: sorted by how loud they were, a take
  // more than 4 dB louder than the softest of its group starts a new velocity layer; takes within
  // a layer are round robins. Layers keep their real difference in level.
  function organize(zones) {
    const info = new Map(), byRoot = new Map();
    for (const z of zones) { if (!byRoot.has(z.root)) byRoot.set(z.root, []); byRoot.get(z.root).push(z); }
    for (const group of byRoot.values()) {
      const known = group.every((z) => Number.isFinite(z.level));
      const sorted = known ? [...group].sort((a, b) => a.level - b.level) : group;
      const layers = [];
      for (const z of sorted) {
        const L = layers[layers.length - 1];
        if (!L || (known && z.level - L[0].level > 4)) layers.push([z]); else L.push(z);
      }
      const top = known ? Math.max(...group.map((z) => z.level)) : 0;
      layers.forEach((L, li) => L.forEach((z, ri) => info.set(z, {
        layer: li, layers: layers.length, take: ri, takes: L.length,
        lvl: layers.length > 1 ? Math.pow(10, (z.level - top) / 20) : 1,
      })));
    }
    return info;
  }
  let org = new Map();
  const strip = (z) => ({ ...(() => { const o = org.get(z) || { layer: 0, layers: 1, lvl: 1 }; return { layer: o.layer, layers: o.layers, gain: z.gain * o.lvl }; })(), amps: z.amps, ratios: z.ratios, rows: z.rows, partials: z.partials, rowMs: z.rowMs, loop: loopOf(z), root: z.root, f0: z.f0, noise: z.noise, noiseBands: z.noiseBands, noiseEdges: z.noiseEdges, resid: z.resid, residBands: z.residBands, residEdges: z.residEdges, pnoise: z.pnoise, pspread: z.pspread, align: z.align, pulse: z.pulse, stereo: z.stereo, extraSlots: z.extraSlots, lockRatios: z.lockRatios, B: z.B, model: z.model, transient: z.transient, harmonic: z.harmonic !== false });
  const send = () => inst && (org = organize([...inst.zones, ...(inst.zonesB || [])])) && post({ type: "instrument", a: inst.zones.map(strip), b: inst.zonesB ? inst.zonesB.map(strip) : null });

  // ---------- notes ----------
  let inst = null, baseNote = 60, mapZone = 0;
  let meter = null, mapImage = null, mapFor = null, view = "partials", mapImageB = null, mapForB = null, mapZoneB = 0;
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
    envT0 = performance.now();
    if (src[0] !== "m") midiSend([0x90 | Math.max(0, (settings.midiCh || 1) - 1), note, velocity]);
    // what is played here goes out the patch bay MIDI jack too (not notes that came in by cable: no loops)
    if (src[0] !== "q") AudioCore.midi(NAME, { type: "on", note, vel: velocity });
    wake().then(() => {
      if (!node || held.get(src) !== note) return;
      post({ type: "on", note, velocity });
    });
    sustained.delete(note);
    held.set(src, note);
    stack.push(note);
    paintKey(note, true);
    const z = nearest(inst.zones, note), zb = inst.zonesB ? nearest(inst.zonesB, note) : 0;
    if (z !== mapZone || zb !== mapZoneB) { mapZone = z; mapZoneB = zb; drawMap(); }
  }
  function noteOff(src) {
    const note = held.get(src);
    if (note === undefined) return;
    if (src[0] !== "m") midiSend([0x80 | Math.max(0, (settings.midiCh || 1) - 1), note, 0]);
    if (src[0] !== "q") AudioCore.midi(NAME, { type: "off", note });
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
  // Custom is the scratch instrument; each saved instrument is edited in its own copy (a draft),
  // so opening one never touches another. custom = whichever is being edited.
  const scratch = { label: "Custom", zones: [], name: "" };
  let custom = scratch;
  const drafts = new Map();
  let saved = [], savedName = ""; // named instruments kept in this browser
  const newBtn = $("[data-synth-new]");
  function editTarget(target) {
    if (target === custom) return;
    custom = target;
    undoStack.length = 0;
    undoBtn.disabled = true;
    savedName = target === scratch ? "" : target.name;
    nameIn.value = target.name || "";
    if (editing) closeTrim();
  }
  let mode = "cello";
  const zoneText = (z) => `${((z.rows * z.rowMs) / 1000).toFixed(1)} s${z.loop ? " \u00b7 loop" : ""}`;

  async function getPreset(id) {
    if (id === "yours") return scratch;
    if (id.startsWith("saved:")) { const it = saved.find((x) => x.name === id.slice(6)); return it ? { label: it.name, zones: it.zones } : { zones: [] }; }
    const label = PRESETS.find(([p]) => p === id)[1];
    if (!cache[id]) {
      say(`Loading ${label}\u2026`);
      const r = await call("fetch", { url: new URL(`${base}presets/${id}.bin`, location.href).href });
      cache[id] = { label, zones: r.zones };
      say("");
    }
    return cache[id];
  }

  // Morph blends whatever is selected into the instrument chosen in the morph strip
  var baseInst = null, morphOn = false, talkOn = false, morphTo = null;
  function use(next) {
    baseInst = next;
    const blend = morphOn && morphTo && morphTo.zones.length && next.zones.length;
    inst = blend ? { ...next, zonesB: morphTo.zones } : next;
    if (blend) mapZoneB = 0;
    if ((morphOn || talkOn) && morphTo && morphTo.zones.length && next.zones.length) morphProfiles = [profileOf(next.zones), profileOf(morphTo.zones)];
    drawMorph();
    send();
    if (!inst.zones.length) { drawMap(); labelKeys(); return; }
    const roots = inst.zones.map((z) => z.root).sort((a, b) => a - b);
    baseNote = Math.max(24, Math.min(84, 12 * Math.floor(roots[(roots.length - 1) >> 1] / 12)));
    mapZone = Math.min(mapZone, inst.zones.length - 1);
    octOut.textContent = noteName(baseNote);
    labelKeys();
    drawMap();
  }

  function editable() { return mode === "yours" || mode.startsWith("saved:"); }
  // place a panel over the screens, morph strip and knobs, leaving the keyboard free to play
  function overlayOver(el) {
    const stage = $(".synth__stage"), ctl = $(".synth__controls");
    el.style.top = `${stage.offsetTop}px`;
    el.style.left = `${stage.offsetLeft}px`;
    el.style.width = `${stage.offsetWidth}px`;
    el.style.height = `${ctl.offsetTop + ctl.offsetHeight - stage.offsetTop}px`;
  }
  window.addEventListener("resize", () => { if (!buildEl.hidden) overlayOver(buildEl); });
  $("[data-synth-build-close]").addEventListener("click", () => { editOpen = false; if (editing) closeTrim(); renderZones(); });
  // saved instruments open for playing; the wrench shows their samples
  var editOpen = false;
  var editBtn = $("[data-synth-edit]");
  editBtn.addEventListener("click", () => { editOpen = !editOpen; if (!editOpen && editing) closeTrim(); renderZones(); });
  async function select(id) {
    if (id !== mode) editOpen = false;
    mode = id;
    if (editBtn && !(id === "yours" || id.startsWith("saved:"))) editBtn.hidden = true;
    if (!editable()) { if (editing) closeTrim(); buildEl.hidden = true; }
    $$("[data-synth-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.synthPreset === id)));
    try {
      if (id === "yours") { editTarget(scratch); renderZones(); }
      if (id.startsWith("saved:")) {
        // open a saved instrument for playing and editing
        const it = saved.find((x) => x.name === id.slice(6));
        if (!it) return;
        if (!drafts.has(it.name)) drafts.set(it.name, { label: it.name, name: it.name, zones: it.zones.slice() });
        editTarget(drafts.get(it.name));
        // its knob settings, loop mode and one-shot
        if (it.knobs) $$("[data-synth-param]").forEach((i) => { const v = it.knobs[i.dataset.synthParam]; if (v !== undefined) { i.value = v; i.dispatchEvent(new Event("input")); } });
        if (it.loopMode && it.loopMode !== loopMode) { const lb = $("[data-synth-loop]"); while (loopMode !== it.loopMode) lb.click(); }
        if (!!it.oneshot !== params.oneshot) $("[data-synth-oneshot]").click();
        setDraw(it.draw || null);
        renderZones();
        $$("[data-synth-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.synthPreset === id)));
        mapZone = 0;
        use(custom);
        return;
      }
      mapZone = 0;
      use(await getPreset(id));
    } catch {
      say("Couldn't load that instrument.");
    }
  }
  $$("[data-synth-preset]").forEach((b) => b.addEventListener("click", () => { wake(); select(b.dataset.synthPreset); }));

  // ---------- morph ----------
  // the instrument strip scrolls sideways when it overflows: fade the edge that has more, and let the wheel scroll it
  const presetsEl = $(".synth__presets");
  function stripFade() {
    const over = presetsEl.scrollWidth > presetsEl.clientWidth + 2;
    presetsEl.classList.toggle("is-more-right", over && presetsEl.scrollLeft + presetsEl.clientWidth < presetsEl.scrollWidth - 2);
    presetsEl.classList.toggle("is-more-left", over && presetsEl.scrollLeft > 2);
  }
  presetsEl.addEventListener("scroll", stripFade);
  presetsEl.addEventListener("wheel", (e) => { if (presetsEl.scrollWidth > presetsEl.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); presetsEl.scrollLeft += e.deltaY; } }, { passive: false });
  new ResizeObserver(stripFade).observe(presetsEl);
  function renderSaved() {
    savedEl.replaceChildren(...saved.map((it) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "filter";
      b.dataset.synthPreset = "saved:" + it.name;
      b.setAttribute("aria-pressed", String(mode === "saved:" + it.name));
      b.textContent = it.name;
      b.addEventListener("click", () => { wake(); select(b.dataset.synthPreset); });
      requestAnimationFrame(stripFade);
      return b;
    }));
    delBtn.hidden = !saved.some((x) => x.name === savedName);
    fillMorphOptions();
  }
  function persistSaved() {
    dbp.then((db) => { if (db) try { db.transaction("kv", "readwrite").objectStore("kv").put(saved, "saved"); } catch {} });
  }
  $("[data-synth-save]").addEventListener("click", () => {
    if (!custom.zones.length) return;
    const name = nameIn.value.trim() || `Instrument ${saved.length + 1}`;
    const wasScratch = custom === scratch;
    const knobs = {};
    $$("[data-synth-param]").forEach((i) => { if (i.dataset.synthParam !== "morph") knobs[i.dataset.synthParam] = +i.value; });
    const it = { name, zones: custom.zones.slice(), knobs, loopMode, oneshot: params.oneshot, draw: drawGain ? Array.from(drawGain) : null }, at = saved.findIndex((x) => x.name === name);
    if (at >= 0) saved[at] = it; else saved.push(it);
    persistSaved();
    // the saved instrument is now edited as its own draft; Custom starts over empty
    drafts.set(name, { label: name, name, zones: custom.zones.slice() });
    if (wasScratch) { scratch.zones = []; scratch.name = ""; save(); }
    editTarget(drafts.get(name));
    mode = "saved:" + name;
    if (wasScratch) editOpen = false;
    renderZones();
    renderSaved();
    $$("[data-synth-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.synthPreset === mode)));
    say(`Saved ${name}`);
  });
  delBtn.addEventListener("click", () => {
    saved = saved.filter((x) => x.name !== savedName);
    drafts.delete(savedName);
    persistSaved();
    renderSaved();
    say("Deleted");
    editTarget(scratch);
    renderZones();
    select(scratch.zones.length ? "yours" : "cello");
  });
  var clearBtn = $("[data-synth-clear]");
  clearBtn.addEventListener("click", () => {
    if (!scratch.zones.length || !confirm(`Remove all ${scratch.zones.length} samples from Custom?`)) return;
    if (editing) closeTrim();
    scratch.zones.length = 0;
    scratch.name = ""; nameIn.value = "";
    undoStack.length = 0; undoBtn.disabled = true;
    save();
    renderZones();
    select("piano");
  });
  newBtn.addEventListener("click", () => { editTarget(scratch); renderZones(); select(scratch.zones.length ? "yours" : "cello"); });
  nameIn.addEventListener("input", () => { if (custom === scratch) scratch.name = nameIn.value; });
  function fillMorphOptions() {
    const opts = [...PRESETS, ...saved.map((x) => ["saved:" + x.name, x.name]), ...(scratch.zones.length ? [["yours", "Custom"]] : [])];
    const keep = morphB.value;
    morphB.replaceChildren(...opts.map(([v, t]) => new Option(t, v)));
    morphB.value = opts.some(([v]) => v === keep) ? keep : "otamatone";
  }
  async function loadMorphTo() {
    fillMorphOptions();
    try { morphTo = await getPreset(morphB.value); } catch { morphTo = null; }
  }
  // the strip's two modes: Morph blends into the target, Talk gives the instrument the target's formants
  async function setMode(mode) {
    morphOn = mode === "morph"; talkOn = mode === "talk";
    $$("[data-synth-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.synthMode === mode)));
    morphPanel.classList.toggle("is-off", !morphOn && !talkOn);
    if (morphOn || talkOn) await loadMorphTo();
    post({ type: "talk", zones: talkOn && morphTo ? morphTo.zones.map(strip) : null });
    if (baseInst) use(baseInst);
  }
  const modeNow = () => (morphOn ? "morph" : talkOn ? "talk" : "off");
  $$("[data-synth-mode]").forEach((b) => b.addEventListener("click", () => { wake(); setMode(modeNow() === b.dataset.synthMode ? "off" : b.dataset.synthMode); }));
  var morphProfiles = null;
  // each partial's average level in the sample nearest middle C, as 0..1 of a 60 dB range
  function profileOf(zones) {
    if (!zones.length) return new Array(48).fill(0);
    const z = zones.reduce((p, q) => (Math.abs(q.root - 60) < Math.abs(p.root - 60) ? q : p));
    const P = Math.min(48, z.partials), avg = new Float64Array(48);
    for (let r = 0; r < z.rows; r++) for (let k = 0; k < P; k++) avg[k] += z.amps[r * z.partials + k];
    const mx = Math.max(...avg) || 1;
    return Array.from(avg, (v) => v / mx);
  }
  morphB.addEventListener("change", () => { if (morphOn || talkOn) setMode(modeNow()); else fillMorphOptions(); });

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
      playing.connect(AudioCore.master());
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
  // the sample list folds away; the choice is remembered
  const foldBtn = $("[data-synth-fold]");
  const setFold = (open) => {
    buildEl.classList.toggle("is-folded", !open);
    foldBtn.setAttribute("aria-expanded", String(open));
    foldBtn.firstElementChild.textContent = open ? "\u25be" : "\u25b8";
    try { localStorage.setItem("resynth-samples-open", open ? "1" : "0"); } catch {}
  };
  foldBtn.addEventListener("click", () => setFold(foldBtn.getAttribute("aria-expanded") !== "true"));
  setFold((() => { try { return localStorage.getItem("resynth-samples-open") !== "0"; } catch { return true; } })());
  function renderZones() {
    // the sample list opens as a panel over the screens and knobs (wrench, or after adding samples)
    if (editBtn) { editBtn.hidden = !editable() || !custom.zones.length; editBtn.setAttribute("aria-pressed", String(editOpen)); }
    buildEl.hidden = !custom.zones.length || !editable() || !editOpen;
    if (!buildEl.hidden) { overlayOver(buildEl); const pp = $("[data-synth-paint-panel]"); if (pp) pp.hidden = true; }
    newBtn.hidden = custom === scratch;
    clearBtn.hidden = custom !== scratch;
    $("[data-synth-count]").textContent = custom.zones.length === 1 ? "1 sample" : `${custom.zones.length} samples`;
    yoursBtn.hidden = !scratch.zones.length;
    zonesEl.replaceChildren(...custom.zones.map((z, i) => {
      const li = document.createElement("li");
      li.className = "synth__zone";
      // the note this sample sits on; change it if the pitch was detected wrong
      const note = document.createElement("select");
      note.className = "synth__zone-note";
      note.setAttribute("aria-label", `Note for ${z.name}`);
      for (let n = 12; n <= 108; n++) note.append(new Option(noteName(n), n));
      note.value = z.root;
      note.addEventListener("change", () => remap(z, +note.value));
      const dot = document.createElement("i");
      dot.className = "synth__zone-dot";
      if (settings.zones) { const c = zoneColor(custom.zones, z); dot.style.background = `rgb(${c[0]} ${c[1]} ${c[2]})`; } else dot.hidden = true;
      const name = document.createElement("span");
      name.className = "synth__zone-name";
      name.textContent = z.name;
      const meta = document.createElement("span");
      meta.className = "synth__zone-meta mono";
      const o = organize(custom.zones).get(z);
      meta.textContent = `${((z.rows * z.rowMs) / 1000).toFixed(1)} s${o && o.layers > 1 ? ` \u00b7 ${o.layer === 0 ? "soft" : o.layer === o.layers - 1 ? "loud" : "mid"}` : ""}${o && o.takes > 1 ? ` \u00b7 take ${o.take + 1}/${o.takes}` : ""}`;
      const btns = document.createElement("span");
      btns.className = "synth__zone-btns";
      if (z.audio) btns.append(small("Orig", `Play the original ${z.name}`, () => playOriginal(z)));
      btns.append(
        small("Synth", `Play ${z.name} resynthesized`, () => playResynth(z)),
        (() => {
          const b = small("Loop", `Loop ${z.name} while held`, () => {
            snapshot();
            z.loopOn = !loopOf(z);
            changed();
            send();
            drawMap();
          });
          b.setAttribute("aria-pressed", String(!!loopOf(z)));
          b.disabled = loopMode !== "auto";
          return b;
        })(),
        ...(z.raw ? [small("Trim", `Trim ${z.name}`, () => openTrim(z))] : []),
        small("\u00d7", `Remove ${z.name}`, () => removeZone(z)),
      );
      const head = document.createElement("span");
      head.className = "synth__zone-head";
      head.append(dot, note);
      li.append(head, name, meta, btns);
      return li;
    }));
    fillMorphOptions();
  }
  function removeZone(z) {
    const i = custom.zones.indexOf(z);
    if (i < 0) return;
    if (editing && editing.zone === z) closeTrim();
    snapshot();
    custom.zones.splice(i, 1);
    changed();
    if (mode === "yours" || mode.startsWith("saved:")) custom.zones.length ? use(custom) : select("cello");
  }
  // Put a sample on another key: that key now plays it at its recorded pitch. Ratios and f0 are
  // rescaled together, so the sound, noise placement and formant reading are unchanged.
  function remap(z, root) {
    const nf = (n) => 440 * Math.pow(2, (n - 69) / 12), s = nf(z.root) / nf(root);
    snapshot();
    const nz = { ...z, root, f0: z.f0 / s, ratios: z.ratios.map((r) => r * s), _fb: undefined };
    custom.zones[custom.zones.indexOf(z)] = nz;
    custom.zones.sort((a, b) => a.root - b.root || a.f0 - b.f0);
    changed();
    if (mode === "yours" || mode.startsWith("saved:")) use(custom);
  }
  // Undo: a snapshot of the sample list (shallow copies, so per-sample settings come back too)
  const undoStack = [], undoBtn = $("[data-synth-undo]");
  function snapshot() {
    undoStack.push(custom.zones.map((z) => ({ ...z })));
    if (undoStack.length > 30) undoStack.shift();
    undoBtn.disabled = false;
  }
  function undo() {
    if (!undoStack.length) return;
    custom.zones = undoStack.pop();
    undoBtn.disabled = !undoStack.length;
    changed();
    if (mode === "yours" || mode.startsWith("saved:")) custom.zones.length ? use(custom) : select("cello");
    say("Undone");
  }
  undoBtn.addEventListener("click", undo);
  document.addEventListener("keydown", (e) => {
    if (mine() && here && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !typing(e.target) && undoStack.length) { e.preventDefault(); undo(); }
  });
  function changed() {
    renderZones();
    save();
  }
  function addZones(zones) {
    // a saved instrument takes new samples only while its samples are open (wrench); otherwise they start Custom
    if (!(mode === "yours" || (mode.startsWith("saved:") && editOpen))) editTarget(scratch);
    snapshot();
    custom.zones.push(...zones);
    custom.zones.sort((a, b) => a.f0 - b.f0);
    mode = custom === scratch ? "yours" : "saved:" + custom.name;
    changed();
    $$("[data-synth-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.synthPreset === mode)));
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
      try { db.transaction("kv", "readwrite").objectStore("kv").put(scratch.zones, "custom"); } catch {}
    }, 300);
  }
  async function restore() {
    const db = await dbp;
    if (!db) return;
    const req = db.transaction("kv").objectStore("kv").get("custom");
    req.onsuccess = () => {
      if (Array.isArray(req.result) && req.result.length) { scratch.zones = req.result; renderZones(); }
    };
    const rs = db.transaction("kv").objectStore("kv").get("saved");
    rs.onsuccess = () => { if (Array.isArray(rs.result)) { saved = rs.result; renderSaved(); } };
  }

  // ---------- export ----------
  $("[data-synth-export]").addEventListener("click", async () => {
    try {
      const zones = custom.zones.map(({ audio, sr, raw, trim, _fb, ...z }) => ({ ...z, loop: loopOf(z) }));
      const name = nameIn.value.trim() || savedName || "Instrument";
      const buf = await call("encode", { inst: { name, zones } });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/octet-stream" }));
      a.download = `${name.replace(/[\\/:*?"<>|]+/g, "-")}.additive`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (err) {
      say(`Export failed: ${err.message}`);
    }
  });

  // ---------- adding samples: audio files, instrument files, recordings ----------
  let queue = Promise.resolve(), recordings = 0, queued = 0, done = 0;
  const enqueue = (job) => {
    queued++;
    queue = queue.then(job).catch((err) => say(err.message)).finally(() => { queued--; done = queued ? done + 1 : 0; });
  };

  // ---------- trimming ----------
  // Loudness envelope for trimming and note detection: the take high-passed at 60 Hz (so rumble
  // and DC don't count), RMS over 10 ms windows every 5 ms, in dB; plus the background level
  // (the quietest 5%, but never closer than 25 dB to the loudest moment).
  function envelope(mono, sr) {
    const hop = Math.max(1, Math.round(0.005 * sr)), win = 2 * hop, a = 1 / (1 + (2 * Math.PI * 60) / sr);
    const hp = new Float32Array(mono.length);
    for (let i = 1; i < mono.length; i++) hp[i] = a * (hp[i - 1] + mono[i] - mono[i - 1]);
    const n = Math.max(0, Math.floor((mono.length - win) / hop) + 1), db = new Float32Array(n);
    for (let j = 0; j < n; j++) { let s = 0; for (let i = j * hop; i < j * hop + win; i++) s += hp[i] * hp[i]; db[j] = 10 * Math.log10(s / win + 1e-12); }
    const sorted = Float32Array.from(db).sort(), peak = sorted[n - 1] ?? -120;
    return { db, hp, hop, n, peak, floor: Math.min(sorted[Math.floor(n * 0.05)] ?? -120, peak - 25) };
  }
  // Where the sound starts and ends. Start: the first moment 15 dB over the background that lasts
  // at least 30 ms (so a click from pressing Rec doesn't count), stepped back to where it first
  // rose 6 dB over the background (soft attacks), minus 5 ms. End: after the last moment 10 dB
  // over the background, the decay is followed until it is within 4 dB of it, plus 50 ms.
  function autoTrim(mono, sr) {
    const E = envelope(mono, sr), { db, n, hop, floor, peak } = E;
    if (n < 10) return [0, mono.length];
    // sustained: at least 5 of the next 6 frames (30 ms) loud, so a loud click can't carry it
    const on = Math.min(floor + 15, peak - 6), held = (j) => { let c = 0; for (let i = j; i < Math.min(n, j + 6); i++) if (db[i] >= on - 6) c++; return c >= 5; };
    let a = 0;
    while (a < n && !(db[a] >= on && held(a))) a++;
    if (a >= n) return [0, mono.length];
    while (a > 0 && db[a - 1] > floor + 6 && db[a - 1] < db[a] + 1) a--;
    let b = n - 1;
    while (b > a && db[b] < floor + 10) b--;
    while (b < n - 1 && db[b + 1] > floor + 4) b++;
    return [Math.max(0, a * hop - Math.round(0.005 * sr)), Math.min(mono.length, (b + 10) * hop + 2 * hop)];
  }
  // Notes in a take: onsets from a jump in loudness (8 dB within 50 ms, after a dip) or from new
  // spectral content with no gap (spectral flux, for legato changes of pitch). Each note runs to
  // the next onset or until it decays to 6 dB over the background. Notes under 150 ms are dropped.
  function findNotes(mono, sr) {
    const E = envelope(mono, sr), { db, hp, hop, floor } = E;
    const N = 1024, step = 4 * hop, frames = Math.floor((hp.length - N) / step);
    if (frames < 4) return [];
    const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    const kmax = Math.min(N / 2, Math.round((8000 * N) / sr));
    let prev = new Float32Array(kmax);
    const flux = new Float32Array(frames), re = new Float64Array(N), im = new Float64Array(N);
    for (let t = 0; t < frames; t++) {
      for (let i = 0; i < N; i++) { re[i] = hp[t * step + i] * win[i]; im[i] = 0; }
      fftInPlace(re, im);
      const cur = new Float32Array(kmax);
      let f = 0;
      for (let k = 1; k < kmax; k++) { cur[k] = Math.log1p(1000 * Math.hypot(re[k], im[k])); f += Math.max(0, cur[k] - prev[k]); }
      flux[t] = t ? f : 0;
      prev = cur;
    }
    const dbAt = (t) => db[Math.min(db.length - 1, Math.round((t * step + N / 2) / hop))] ?? -120;
    const onsets = [];
    for (let t = 2; t < frames - 1; t++) {
      if (dbAt(t) < floor + 15) continue;
      // local flux peak clearly above its neighbourhood
      let lo = Infinity, sum = 0, c = 0;
      for (let j = Math.max(0, t - 12); j < Math.min(frames, t + 12); j++) { sum += flux[j]; c++; lo = Math.min(lo, flux[j]); }
      const fluxHit = flux[t] > flux[t - 1] && flux[t] >= flux[t + 1] && flux[t] > 2.2 * (sum / c) && flux[t] > 1.5 * lo + 1;
      // loudness jump after a dip
      const now = dbAt(t), before = Math.min(dbAt(t - 1), dbAt(t - 2));
      const jump = now - before > 8 / 3 && now - Math.min(...[3, 4, 5].map((d) => dbAt(Math.max(0, t - d)))) > 8;
      if (fluxHit || jump) onsets.push(t);
    }
    const merged = [];
    for (const t of onsets) if (!merged.length || (t - merged[merged.length - 1]) * step > 0.12 * sr) merged.push(t);
    const notes = [];
    merged.forEach((t, i) => {
      let s = Math.max(0, t * step + N / 2 - Math.round(0.03 * sr));
      const next = i + 1 < merged.length ? merged[i + 1] * step + N / 2 - Math.round(0.03 * sr) : hp.length;
      let j = Math.round(s / hop) + 4, peakDb = -120;
      while (j < db.length && j * hop < next) { peakDb = Math.max(peakDb, db[j]); if (db[j] < floor + 6 && j * hop > s + 0.1 * sr) break; j++; }
      const e = Math.min(next, j * hop + Math.round(0.05 * sr));
      if (e - s >= 0.15 * sr && peakDb > floor + 18) notes.push([s, e]);
    });
    return notes;
  }
  function fftInPlace(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let j = 0; j < len / 2; j++) {
          const a = i + j, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nc = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nc;
        }
      }
    }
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
    say(queued > 1 ? `Analyzing ${done + 1} of ${done + queued}\u2026` : "Analyzing\u2026");
    progress(0.02);
    try {
      const z = await call("analyze", { samples: left, right, sr: raw.sr }, right ? [left.buffer, right.buffer] : [left.buffer], (msg) => progress(stepOf(msg)));
      const zone = { ...z, name, audio, sr: raw.sr, raw, trim: [s, e] };
      if (replace && custom.zones.includes(replace)) {
        snapshot();
        custom.zones.splice(custom.zones.indexOf(replace), 1, zone);
        custom.zones.sort((a, b) => a.f0 - b.f0);
        changed();
        if (mode === "yours" || mode.startsWith("saved:")) use(custom);
      } else addZones([zone]);
      say("");
      return zone;
    } catch (err) {
      say(`${name}: ${err.message}`);
    } finally {
      root.classList.remove("is-busy");
      progress(-1);
    }
  }
  function openSamples() { editOpen = true; renderZones(); }
  // after a new sample: say where it went, with Play, Trim/Split, Undo and the full list one click away
  function announce(zone, notes) {
    if (!custom.zones.includes(zone)) return;
    const trim = (split) => () => { openSamples(); openTrim(zone); if (split) { const b = $("[data-synth-trim-split]"); if (b && !b.hidden) b.click(); } };
    sayWith(notes > 1 ? `${zone.name}: ${notes} notes found` : `Added ${zone.name} on ${noteName(zone.root)}`, [
      ...(notes > 1 ? [["Split", trim(true)]] : [["Play", () => playResynth(zone)]]),
      ["Trim", trim(false)],
      ["Undo", () => { undo(); say(""); }],
      ["Samples", openSamples],
    ]);
  }
  // analysis progress: the analyzer's steps mapped to how far along they are
  const STEP = [["Trimming", 0.05], ["FFT", 0.1], ["pitch", 0.2], ["stretch", 0.3], ["second pass", 0.55], ["Tracking", 0.4], ["Subtracting", 0.65], ["extra", 0.72], ["Building", 0.8], ["residual", 0.88], ["stereo", 0.95]];
  const stepOf = (msg) => { const s = STEP.find(([w]) => msg.includes(w)); return s ? s[1] : null; };
  const progEl = $("[data-synth-progress]");
  function progress(x) {
    if (x === null) return;
    progEl.hidden = x < 0;
    if (x >= 0) progEl.firstElementChild.style.width = `${Math.round(x * 100)}%`;
  }

  async function addAudio(arrayBuf, name) {
    await wake();
    let decoded;
    try {
      decoded = await AudioCore.ctx().decodeAudioData(arrayBuf);
    } catch {
      say(`Couldn't read ${name}. Use a WAV, MP3, M4A or OGG of a single note.`);
      return;
    }
    // left and right go to the analyzer separately (it works on mid and side)
    const sr = decoded.sampleRate, max = 600 * sr; // up to 10 minutes; long takes can be split into notes
    const raw = { sr, left: decoded.getChannelData(0).slice(0, max), right: decoded.numberOfChannels > 1 ? decoded.getChannelData(1).slice(0, max) : null };
    const mono = monoOf(raw), [s, e] = autoTrim(mono, sr);
    const zone = await analyzeTake(raw, s, e, name, null);
    if (zone) announce(zone, findNotes(mono, sr).length);
  }

  // ---------- trim editor ----------
  const trimEl = $("[data-synth-trim]"), wave = $("[data-synth-wave]"), trimInfo = $("[data-synth-trim-info]");
  var editing = null;
  function openTrim(z) {
    setFold(true);
    const mono = monoOf(z.raw);
    editing = { zone: z, raw: z.raw, mono, s: z.trim[0], e: z.trim[1], drag: null, notes: findNotes(mono, z.raw.sr), play: null };
    splitBtn.hidden = editing.notes.length < 2;
    splitBtn.textContent = `Split ${editing.notes.length}`;
    trimEl.hidden = false;
    drawWave();
    trimEl.scrollIntoView({ block: "nearest" });
  }
  function closeTrim() { editing = null; trimEl.hidden = true; if (playing) try { playing.stop(); } catch {} }
  const splitBtn = $("[data-synth-trim-split]");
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
    // detected notes
    g.strokeStyle = "rgba(255, 255, 255, 0.45)";
    g.setLineDash([4, 4]);
    for (const [a] of editing.notes) { const x = (a / n) * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    g.setLineDash([]);
    g.fillStyle = SIGNAL;
    g.fillRect(xs - 1, 0, 3, H);
    g.fillRect(xe - 2, 0, 3, H);
    // playhead while previewing
    if (editing.play) {
      const at = editing.play.s + (ctx.currentTime - editing.play.t0) * raw.sr;
      if (at < editing.play.e) { g.fillStyle = FG; g.fillRect((at / n) * W, 0, 2, H); }
      else editing.play = null;
    }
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
    playing.connect(AudioCore.master());
    playing.start();
    editing.play = { t0: ctx.currentTime, s, e };
    const tick = () => { if (!editing || !editing.play) { drawWave(); return; } drawWave(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }));
  // one sample per detected note, replacing the take (Undo brings it back)
  splitBtn.addEventListener("click", () => {
    const { raw, notes, zone } = editing, base = zone.name.replace(/\.[a-z0-9]+$/i, "");
    closeTrim();
    snapshot();
    custom.zones.splice(custom.zones.indexOf(zone), 1);
    changed();
    notes.forEach(([s, e], i) => enqueue(() => analyzeTake(raw, s, e, `${base} ${i + 1}`, null)));
  });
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
      if (!custom.zones.length && r.name && r.name !== "Instrument") nameIn.value = r.name;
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
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(settings.in ? { deviceId: { exact: settings.in } } : {}) } });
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
      recBtn.textContent = "";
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
      recBtn.textContent = `${s.toFixed(1)}s`;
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
    takeBtn.textContent = "Stop";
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
    takeLink.textContent = `WAV ${(len / 2 / sr).toFixed(1)} s`;
    takeLink.hidden = false;
    take = null;
    takeBtn.disabled = false;
    takeBtn.textContent = "Bounce";
    takeBtn.classList.remove("is-rec");
  }

  // ---------- MIDI ----------
  let midi = null;
  async function connectMidi(e) {
    if (midi) return midi;
    if (!navigator.requestMIDIAccess) { say("This browser doesn't support MIDI. Chrome and Edge do."); return null; }
    try {
      midi = await navigator.requestMIDIAccess();
      midi.onstatechange = hookMidi;
      hookMidi();
      if (e) wake();
      return midi;
    } catch {
      say("MIDI access was blocked.");
      return null;
    }
  }
  function hookMidi() {
    if (!midi) return;
    const names = [];
    midi.inputs.forEach((input) => {
      const on = settings.midiIn === "all" || settings.midiIn === input.id;
      input.onmidimessage = on ? onMidi : null;
      if (on) names.push(input.name);
    });
    midiBtn.hidden = true;
    fillMidiSelects();
  }
  midiBtn.addEventListener("click", connectMidi);
  // reconnect on later visits once the browser has allowed MIDI
  if (navigator.permissions && navigator.requestMIDIAccess) {
    navigator.permissions.query({ name: "midi" }).then((p) => { if (p.state === "granted") connectMidi(); }).catch(() => {});
  }
  // browsers only start audio after a click or key press, and MIDI notes don't count
  const unlock = () => { if (midi) { wake(); document.removeEventListener("pointerdown", unlock); document.removeEventListener("keydown", unlock); } };
  document.addEventListener("pointerdown", unlock);
  document.addEventListener("keydown", unlock);
  let toldClick = false;
  // notes played here (keys, mouse, computer keyboard) also go to the MIDI output, if one is chosen
  function midiSend(bytes) {
    if (!midi || !settings.midiOut) return;
    const out = midi.outputs.get(settings.midiOut);
    if (out) try { out.send(bytes); } catch {}
  }
  // ---------- patches: saved knob settings, separate from instruments ----------
  // Values are in knob units; anything left out is at its default. Vol and the morph amount are
  // never part of a patch, so recalling one doesn't jump the level.
  const FACTORY = [
    ["Init", {}],
    ["Pluck", { damp: 55, release: 15 }],
    ["Bell", { damp: -55, stretch: 35, room: 35, release: 70 }],
    ["Hollow", { oddeven: -100 }],
    ["Octave up", { oddeven: 100 }],
    ["Choir", { ens: 70, attack: 55, release: 65, room: 40, width: 160 }],
    ["Wah", { cutoff: 55, res: 75 }],
    ["Metal", { shift: 30, damp: 25, room: 25 }],
    ["Giant", { vowel: -55 }],
    ["Chipmunk", { vowel: 55 }],
    ["Drone", { scan: 35, attack: 45, release: 70, ens: 35, room: 30 }],
    ["Chord", { harm: 100, room: 30 }, { chord: "Major" }],
    ["Gamelan", { harm: 100, damp: -40, room: 35 }, { chord: "Pentatonic" }],
    ["Sweep", { cutoff: 55, res: 60, lforate: 30, lfoamt: 60 }, { mods: { lfo: ["cutoff"] } }],
    ["Pluck filter", { cutoff: 35, res: 40, envtime: 35, envamt: 60 }, { mods: { env: ["cutoff"] } }],
  ];
  const patchSel = $("[data-synth-patch]");
  let userPatches = [];
  try { userPatches = JSON.parse(localStorage.getItem("resynth-patches") || "[]"); } catch {}
  const patchable = () => $$("[data-synth-param]").filter((i) => !["morph", "talk", "volume"].includes(i.dataset.synthParam));
  function fillPatches(value) {
    const og = (label, items) => { const g = document.createElement("optgroup"); g.label = label; g.append(...items); return g; };
    patchSel.replaceChildren(
      og("Built-in", FACTORY.map(([n]) => new Option(n, "f:" + n))),
      ...(userPatches.length ? [og("Yours", userPatches.map((p) => new Option(p.name, "u:" + p.name)))] : []),
      og("\u2014", [new Option("Save patch\u2026", "save"), ...(value && value.startsWith("u:") ? [new Option(`Delete ${value.slice(2)}`, "delete")] : [])]),
    );
    patchSel.value = value || "f:Init";
    patchSel.dataset.current = patchSel.value;
  }
  function applyPatch(p) {
    for (const i of patchable()) { const v = p.knobs[i.dataset.synthParam]; i.value = String(v !== undefined ? v : i.dataset.default); i.dispatchEvent(new Event("input")); }
    if (!!p.oneshot !== params.oneshot) $("[data-synth-oneshot]").click();
    const want = p.loopMode || "auto", lb = $("[data-synth-loop]");
    while (loopMode !== want) lb.click();
    setDraw(p.draw || null);
    setChord(p.chord || "Major");
    lfoShape.value = p.lfoShape || "sine";
    setMods(p.mods || null);
  }
  patchSel.addEventListener("change", () => {
    const v = patchSel.value, cur = patchSel.dataset.current;
    if (v === "save") {
      const name = (prompt("Patch name", cur && cur.startsWith("u:") ? cur.slice(2) : "") || "").trim();
      if (!name) { patchSel.value = cur; return; }
      const knobs = {};
      for (const i of patchable()) if (+i.value !== +i.dataset.default) knobs[i.dataset.synthParam] = +i.value;
      const p = { name, knobs, oneshot: params.oneshot, loopMode, draw: drawGain ? Array.from(drawGain) : null, chord: chordSel.value, lfoShape: lfoShape.value, mods: { lfo: [...mods.lfo], env: [...mods.env] } };
      const at = userPatches.findIndex((x) => x.name === name);
      if (at >= 0) userPatches[at] = p; else userPatches.push(p);
      localStorage.setItem("resynth-patches", JSON.stringify(userPatches));
      fillPatches("u:" + name);
      say(`Saved patch ${name}`);
      return;
    }
    if (v === "delete") {
      const name = cur.slice(2);
      if (!confirm(`Delete the patch "${name}"?`)) { patchSel.value = cur; return; }
      userPatches = userPatches.filter((x) => x.name !== name);
      localStorage.setItem("resynth-patches", JSON.stringify(userPatches));
      fillPatches("f:Init");
      return;
    }
    const fp = v.startsWith("f:") && FACTORY.find(([n]) => n === v.slice(2));
    const p = fp ? { knobs: fp[1], ...(fp[2] || {}) } : userPatches.find((x) => x.name === v.slice(2));
    if (p) applyPatch(p);
    fillPatches(v);
  });
  fillPatches("f:Init");

  // ---------- Harmonize: the chord partials are pulled toward ----------
  const CHORD_NOTES = { Major: [0, 4, 7], Minor: [0, 3, 7], Fifth: [0, 7], Sus4: [0, 5, 7], Maj7: [0, 4, 7, 11], Min7: [0, 3, 7, 10], Pentatonic: [0, 2, 4, 7, 9], "Whole tone": [0, 2, 4, 6, 8, 10], Octave: [0] };
  const chordSel = $("[data-synth-chord]");
  function setChord(name) { chordSel.value = CHORD_NOTES[name] ? name : "Major"; params.chord = CHORD_NOTES[chordSel.value]; post({ type: "param", name: "chord", value: params.chord }); }
  chordSel.addEventListener("change", () => setChord(chordSel.value));
  setChord("Major");

  // ---------- modulators: an LFO and a note envelope, assignable to any knob ----------
  const mods = { lfo: new Set(), env: new Set() };
  const NOT_MODDABLE = new Set(["lforate", "lfoamt", "envtime", "envamt", "volume"]);
  const lfoShape = $("[data-synth-lfoshape]");
  let lfoPh = 0, lfoLast = 0, rnd = 0, envT0 = -1e9;
  function modsChanged(name) {
    const k = knobOf(name);
    if (k) k.classList.toggle("is-mod", mods.lfo.has(name) || mods.env.has(name));
    if (!mods.lfo.has(name) && !mods.env.has(name)) { const i = $(`[data-synth-param='${name}']`); if (i) i.dispatchEvent(new Event("input")); }
  }
  function setMods(m2) {
    const before = [...mods.lfo, ...mods.env];
    mods.lfo = new Set((m2 && m2.lfo) || []); mods.env = new Set((m2 && m2.env) || []);
    new Set([...before, ...mods.lfo, ...mods.env]).forEach(modsChanged);
  }
  // send a value to the engine without moving the knob (the knob stays the centre of the modulation)
  function sendLive(name, v) {
    const c = CONTROLS[name], x = c.value(v);
    if (name === "morph") { morphValue = x; post({ type: "morph", value: x }); drawMorph(); return; }
    params[name] = x;
    post({ type: "param", name, value: x });
    if (name === "talk") drawMorph();
  }
  function runMods(now) {
    if (!mods.lfo.size && !mods.env.size) return;
    const dt = Math.min(0.1, (now - (lfoLast || now)) / 1000); lfoLast = now;
    const prev = lfoPh;
    lfoPh = (lfoPh + dt * CONTROLS.lforate.value(+$("[data-synth-param='lforate']").value)) % 1;
    if (lfoPh < prev) rnd = Math.random() * 2 - 1;
    const sh = lfoShape.value, p = lfoPh;
    const lfo = sh === "tri" ? 1 - 4 * Math.abs(p - 0.5) : sh === "saw" ? 2 * p - 1 : sh === "square" ? (p < 0.5 ? 1 : -1) : sh === "random" ? rnd : Math.sin(2 * Math.PI * p);
    const la = +$("[data-synth-param='lfoamt']").value / 100;
    const et = (now - envT0) / 1000, T = CONTROLS.envtime.value(+$("[data-synth-param='envtime']").value);
    const env = et < 0.005 ? et / 0.005 : Math.exp(-(et - 0.005) / T), ea = +$("[data-synth-param='envamt']").value / 100;
    for (const name of new Set([...mods.lfo, ...mods.env])) {
      const i = $(`[data-synth-param='${name}']`);
      if (!i) continue;
      const lo = +i.min, hi = +i.max, span = hi - lo;
      let v = +i.value;
      if (mods.lfo.has(name)) v += lfo * la * span * 0.5;
      if (mods.env.has(name)) v += env * ea * span;
      v = Math.max(lo, Math.min(hi, v));
      sendLive(name, v);
      const k = knobOf(name), dot = k && k.querySelector && k.querySelector(".knob__mod");
      if (dot) { const a = A0 + ((v - lo) / span) * (A1 - A0); dot.setAttribute("cx", String(24 + 21 * Math.sin(a))); dot.setAttribute("cy", String(24 - 21 * Math.cos(a))); }
    }
  }
  const modTick = (t) => { runMods(t); requestAnimationFrame(modTick); };
  requestAnimationFrame(modTick);

  // ---------- MIDI learn: any CC can move any knob ----------
  var learn = null;
  const knobOf = (name) => { const i = $(`[data-synth-param='${name}']`); return i ? i.closest("[data-knob]") || i.closest(".synth__vol") || morphPanel : null; };
  const labelOf = (name) => { const i = $(`[data-synth-param='${name}']`); return (i && i.getAttribute("aria-label")) || name; };
  function markCC() {
    $$("[data-synth-param]").forEach((i) => {
      const n = Object.keys(settings.cc).find((c) => settings.cc[c] === i.dataset.synthParam), k = knobOf(i.dataset.synthParam);
      if (k) k.title = n ? `MIDI CC ${n}` : "";
    });
  }
  function startLearn(name) {
    endLearn();
    learn = name;
    const k = knobOf(name); if (k) k.classList.add("is-learning");
    connectMidi().then((ok) => say(ok ? `Move a knob or slider on your MIDI controller to link it to ${labelOf(name)} (Esc cancels).` : "No MIDI access."));
  }
  function endLearn() { if (learn) { const k = knobOf(learn); if (k) k.classList.remove("is-learning"); } learn = null; }
  function cc(num, val) {
    if (learn) {
      for (const c of Object.keys(settings.cc)) if (settings.cc[c] === learn) delete settings.cc[c];
      settings.cc[num] = learn;
      saveSettings();
      say(`CC ${num} \u2192 ${labelOf(learn)}`);
      endLearn();
      markCC();
      return;
    }
    const name = settings.cc[num], i = name && $(`[data-synth-param='${name}']`);
    if (!i) return;
    i.value = String(Math.round(+i.min + (val / 127) * (+i.max - +i.min)));
    i.dispatchEvent(new Event("input"));
  }
  // right-click a knob (or the morph strip): link it to a MIDI control, or remove the link
  const ccMenu = document.createElement("div");
  ccMenu.className = "synth__keymenu synth__ccmenu";
  ccMenu.hidden = true;
  root.append(ccMenu);
  function openCCMenu(name, at, e) {
    e.preventDefault();
    const n = Object.keys(settings.cc).find((c) => settings.cc[c] === name);
    const head = document.createElement("div");
    head.className = "synth__keymenu-head mono";
    head.textContent = labelOf(name) + (n ? ` \u00b7 CC ${n}` : "");
    const row = document.createElement("div");
    row.className = "synth__keymenu-row";
    row.append(small("Learn", "Link to the next MIDI control you move", () => { ccMenu.hidden = true; startLearn(name); }));
    if (n) row.append(small("Unlink", "Remove the MIDI link", () => { delete settings.cc[n]; saveSettings(); markCC(); ccMenu.hidden = true; }));
    const rows = [head, row];
    if (!NOT_MODDABLE.has(name)) {
      const mr = document.createElement("div");
      mr.className = "synth__keymenu-row";
      for (const [key, label] of [["lfo", "LFO"], ["env", "Env"]]) {
        const bt = small(label, `Move this knob with the ${label === "LFO" ? "LFO" : "note envelope"} (Mod group)`, () => {
          if (mods[key].has(name)) mods[key].delete(name); else mods[key].add(name);
          bt.setAttribute("aria-pressed", String(mods[key].has(name)));
          modsChanged(name);
        });
        bt.setAttribute("aria-pressed", String(mods[key].has(name)));
        mr.append(bt);
      }
      rows.push(mr);
    }
    ccMenu.replaceChildren(...rows);
    ccMenu.hidden = false;
    const r = at.getBoundingClientRect(), rr = root.getBoundingClientRect();
    ccMenu.style.left = `${Math.max(8, Math.min(rr.width - ccMenu.offsetWidth - 8, r.left - rr.left + r.width / 2 - ccMenu.offsetWidth / 2))}px`;
    ccMenu.style.top = `${Math.max(8, r.top - rr.top - ccMenu.offsetHeight - 6)}px`;
  }
  $$("[data-knob]").forEach((k) => k.addEventListener("contextmenu", (e) => openCCMenu(k.querySelector("input").dataset.synthParam, k, e)));
  $(".synth__vol").addEventListener("contextmenu", (e) => openCCMenu("volume", $(".synth__vol"), e));
  morphPanel.addEventListener("contextmenu", (e) => openCCMenu(talkOn ? "talk" : "morph", morphPanel, e));
  document.addEventListener("pointerdown", (e) => { if (!ccMenu.hidden && !ccMenu.contains(e.target)) ccMenu.hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { ccMenu.hidden = true; if (learn) { endLearn(); say(""); } } });
  $("[data-set-cc-clear]").addEventListener("click", () => { settings.cc = {}; saveSettings(); markCC(); say("MIDI links cleared"); });
  markCC();
  // MPE: each note on its own channel (2-16) with its own bend, pressure and slide; channel 1 is global
  const chNote = {}, chPend = {};
  function expr(ch, fields) {
    const note = chNote[ch];
    if (note === undefined) { chPend[ch] = { ...(chPend[ch] || {}), ...fields }; return; }
    post({ type: "expr", note, ...fields });
  }
  function onMidi(e) {
    const [st, d1, d2] = e.data, cmd = st & 0xf0, ch = st & 0x0f, mpe = settings.mpe && ch > 0;
    if (!settings.mpe && settings.midiCh && ch !== settings.midiCh - 1 && cmd >= 0x80 && cmd < 0xf0) return;
    if (mpe && cmd === 0x90 && d2 > 0) { chNote[ch] = d1; post({ type: "expr", note: d1, ...(chPend[ch] || {}) }); delete chPend[ch]; }
    if (mpe && (cmd === 0x80 || (cmd === 0x90 && d2 === 0))) { delete chNote[ch]; delete chPend[ch]; setTimeout(() => post({ type: "exprClear", note: d1 }), 0); }
    if (mpe && cmd === 0xe0) { expr(ch, { bendN: ((((d2 << 7) | d1) - 8192) / 8192) * 48 }); return; }
    if (mpe && cmd === 0xd0) { expr(ch, { press: d1 / 127 }); return; }
    if (mpe && cmd === 0xb0 && d1 === 74) { expr(ch, { slide: d2 / 127 }); return; }
    if (cmd === 0xd0) { post({ type: "expr", note: -1, press: d1 / 127 }); return; } // channel aftertouch: every note
    if (cmd === 0xa0) { post({ type: "expr", note: d1, press: d2 / 127 }); return; } // poly aftertouch
    if (cmd === 0x90 && d2 > 0) {
      if ((!ctx || ctx.state !== "running") && !toldClick) { toldClick = true; say("Click the page once to turn on sound."); }
      noteOn("m" + d1, d1, d2);
    }
    else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) noteOff("m" + d1);
    else if (cmd === 0xb0 && d1 === 64) setPedal(d2 >= 64);
    else if (cmd === 0xe0) { params.bend = (((d2 << 7) | d1) - 8192) / 8192 * 2; post({ type: "param", name: "bend", value: params.bend }); }
    else if (cmd === 0xb0 && (d1 === 120 || d1 === 123)) { post({ type: "panic" }); held.clear(); sustained.clear(); keyEls.forEach((k) => k.classList.remove("is-down")); }
    else if (cmd === 0xb0) cc(d1, d2);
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
    volume: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    width: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    formant: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    room: { value: (v) => v / 100, show: (x, v) => (v ? `${v}%` : "Off") },
    glide: { value: (v) => (v > 0 ? 0.01 * Math.pow(100, (v - 1) / 99) : 0), show: (x) => (x === 0 ? "Off" : x < 1 ? `${Math.round(x * 1000)} ms` : `${x.toFixed(2)} s`) },
    morph: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    vowel: { value: (v) => Math.pow(2, (v / 100) * 12 / 12), show: (x, v) => (v ? `${v > 0 ? "+" : ""}${((v / 100) * 12).toFixed(1)} st` : "Off") },
    oddeven: { value: (v) => v / 100, show: (x, v) => (v ? (v < 0 ? `Odd ${-v}%` : `Even ${v}%`) : "Both") },
    damp: { value: (v) => v / 100, show: (x, v) => (v ? (v > 0 ? `Highs ${v}` : `Lows ${-v}`) : "Off") },
    ens: { value: (v) => v / 100, show: (x, v) => (v ? `${Math.round(v * 0.12)} ct` : "Off") },
    shift: { value: (v) => Math.sign(v) * (v / 100) ** 2 * 600, show: (x) => (x ? `${x > 0 ? "+" : ""}${Math.round(x)} Hz` : "Off") },
    cutoff: { value: (v) => (v >= 100 ? 0 : 60 * Math.pow(2, (v / 100) * 8.3)), show: (x) => (x ? (x < 1000 ? `${Math.round(x)} Hz` : `${(x / 1000).toFixed(1)} k`) : "Open") },
    res: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    talk: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    harm: { value: (v) => v / 100, show: (x, v) => (v ? `${v}%` : "Off") },
    lforate: { value: (v) => 0.05 * Math.pow(400, v / 100), show: (x) => (x < 1 ? `${x.toFixed(2)} Hz` : `${x.toFixed(1)} Hz`) },
    lfoamt: { value: (v) => v / 100, show: (x, v) => `${v}%` },
    envtime: { value: (v) => 0.02 * Math.pow(250, v / 100), show: (x) => (x < 1 ? `${Math.round(x * 1000)} ms` : `${x.toFixed(1)} s`) },
    envamt: { value: (v) => v / 100, show: (x, v) => `${v > 0 ? "+" : ""}${v}%` },
    vibrato: { value: (v) => v / 100, show: (x, v) => (v ? `${Math.round(v * 0.4)} ct` : "Off") },
    scan: { value: (v) => (v > 0 ? (v - 1) / 99 : -1), show: (x, v) => (v ? `${v}%` : "Off") },
  };
  $$("[data-synth-param]").forEach((input) => {
    const name = input.dataset.synthParam, c = CONTROLS[name], out = input.parentElement.querySelector("output") || (input.closest(".synth__vol") && input.closest(".synth__vol").querySelector("output"));
    const apply = () => {
      const v = +input.value, x = c.value(v);
      if (out) out.textContent = c.show(x, v);
      if (name === "morph") { morphValue = x; post({ type: "morph", value: x }); drawMorph(); return; }
      params[name] = x;
      post({ type: "param", name, value: x });
      if (name === "limit") drawMap();
      if (name === "talk") drawMorph();
    };
    input.addEventListener("input", apply);
    apply();
  });
  $("[data-synth-loop]").addEventListener("click", (e) => {
    loopMode = { auto: "on", on: "off", off: "auto" }[loopMode];
    const b = e.currentTarget;
    b.textContent = "Loop " + loopMode;
    b.setAttribute("aria-pressed", loopMode === "on" ? "true" : loopMode === "off" ? "false" : "mixed");
    send();
    renderZones();
    drawMap();
  });
  $("[data-synth-oneshot]").addEventListener("click", (e) => {
    params.oneshot = !params.oneshot;
    e.currentTarget.setAttribute("aria-pressed", String(params.oneshot));
    post({ type: "param", name: "oneshot", value: params.oneshot });
  });

  // ---------- knobs ----------
  // Drag up/down (shift for fine), scroll wheel, arrow keys on focus, double-click to reset.
  const arcPath = (a0, a1, r = 18) => {
    const p = (a) => `${24 + r * Math.sin(a)} ${24 - r * Math.cos(a)}`;
    return `M ${p(a0)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}`;
  };
  const A0 = (-135 * Math.PI) / 180, A1 = (135 * Math.PI) / 180;
  $$("[data-knob]").forEach((k) => {
    const input = k.querySelector("input"), svg = k.querySelector("svg"), lo = +input.min, hi = +input.max;
    const zero = lo < 0 ? 0 : lo; // bipolar knobs fill from the centre
    k.querySelector(".knob__track").setAttribute("d", arcPath(A0, A1));
    { const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle"); dot.setAttribute("class", "knob__mod"); dot.setAttribute("r", "2.6"); dot.setAttribute("cx", "24"); dot.setAttribute("cy", "3"); svg.append(dot); }
    const draw = () => {
      const t = (+input.value - lo) / (hi - lo), a = A0 + t * (A1 - A0), az = A0 + ((zero - lo) / (hi - lo)) * (A1 - A0);
      k.querySelector(".knob__arc").setAttribute("d", Math.abs(a - az) < 0.01 ? "" : arcPath(Math.min(a, az), Math.max(a, az)));
      k.querySelector(".knob__tick").setAttribute("transform", `rotate(${(a * 180) / Math.PI} 24 24)`);
    };
    const set = (v) => { input.value = Math.round(Math.min(hi, Math.max(lo, v))); input.dispatchEvent(new Event("input")); };
    input.addEventListener("input", draw);
    let drag = null;
    svg.addEventListener("pointerdown", (e) => { e.preventDefault(); svg.setPointerCapture(e.pointerId); drag = { y: e.clientY, v: +input.value }; input.focus({ preventScroll: true }); });
    svg.addEventListener("pointermove", (e) => { if (drag) set(drag.v + ((drag.y - e.clientY) / (e.shiftKey ? 600 : 150)) * (hi - lo)); });
    ["pointerup", "pointercancel"].forEach((t) => svg.addEventListener(t, () => { drag = null; }));
    svg.addEventListener("dblclick", () => set(+input.dataset.default));
    svg.addEventListener("wheel", (e) => { e.preventDefault(); set(+input.value - Math.sign(e.deltaY) * Math.max(1, (hi - lo) / 50)); }, { passive: false });
    draw();
  });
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
  // Computer keyboard, the usual DAW layout by physical key: home row = white notes, row above = black.
  const KEYCODES = ["KeyA", "KeyW", "KeyS", "KeyE", "KeyD", "KeyF", "KeyT", "KeyG", "KeyY", "KeyH", "KeyU", "KeyJ", "KeyK", "KeyO", "KeyL", "KeyP", "Semicolon", "Quote"];
  const LETTERS = ["A", "W", "S", "E", "D", "F", "T", "G", "Y", "H", "U", "J", "K", "O", "L", "P", ";", "'"];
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
  const zoneColor = (zones, z) => {
    const sorted = [...new Set(zones.map((x) => x.root))].sort((a, b) => a - b), i = sorted.indexOf(z.root);
    // muted: half way from the spectrum colour toward the ivory of the keys
    const c = specAt(sorted.length > 1 ? (0.9 * i) / (sorted.length - 1) : 0.15), iv = [232, 222, 196];
    return c.map((v, j) => Math.round(0.5 * v + 0.5 * iv[j]));
  };
  function keyColor(zones, note) {
    const seen = new Set(), sorted = [...zones].sort((a, b) => a.root - b.root).filter((z) => !seen.has(z.root) && seen.add(z.root)), col = (z) => zoneColor(zones, z);
    let mix;
    if (note <= sorted[0].root) mix = [[sorted[0], 1]];
    else if (note >= sorted[sorted.length - 1].root) mix = [[sorted[sorted.length - 1], 1]];
    else {
      let i = 0;
      while (sorted[i + 1].root < note) i++;
      const lo = sorted[i], hi = sorted[i + 1], x = (note - lo.root) / (hi.root - lo.root);
      mix = [[lo, 1 - x], [hi, x]];
    }
    const c = [0, 0, 0];
    for (const [z, w] of mix) { const zc = col(z); for (let j = 0; j < 3; j++) c[j] += zc[j] * w; }
    return c.map(Math.round).join(" ");
  }
  function labelKeys() {
    const zs = settings.zones && inst && inst.zones.length ? inst.zones : null;
    keyEls.forEach((k, i) => {
      const note = baseNote + i;
      if (zs) k.style.setProperty("--zc", keyColor(zs, note)); else k.style.removeProperty("--zc");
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
    if (e.button === 2) return;
    closeKeyMenu();
    keysEl.setPointerCapture(e.pointerId);
    const note = baseNote + +k.dataset.offset;
    noteOn("p" + e.pointerId, note, velocityAt(k, e.clientY));
    // long press on a touch screen opens the menu
    if (e.pointerType === "touch") {
      clearTimeout(pressTimer);
      pressTimer = setTimeout(() => { if (held.get("p" + e.pointerId) === note && openKeyMenu(note, k)) noteOff("p" + e.pointerId); }, 550);
    }
  });
  let pressTimer = 0;
  keysEl.addEventListener("pointerup", () => clearTimeout(pressTimer));
  keysEl.addEventListener("contextmenu", (e) => {
    const k = e.target.closest(".synth__key");
    if (!k) return;
    e.preventDefault();
    openKeyMenu(baseNote + +k.dataset.offset, k);
  });
  // ---------- key menu: the samples on a key ----------
  const keyMenu = document.createElement("div");
  keyMenu.className = "synth__keymenu";
  keyMenu.hidden = true;
  keyMenu.setAttribute("role", "dialog");
  root.append(keyMenu);
  function openKeyMenu(note, k) {
    if (!(mode === "yours" || mode.startsWith("saved:"))) return false;
    const zs = custom.zones.filter((z) => z.root === note);
    if (!zs.length) return false;
    keyMenu.setAttribute("aria-label", `Samples on ${noteName(note)}`);
    const head = document.createElement("div");
    head.className = "synth__keymenu-head mono";
    head.textContent = noteName(note);
    keyMenu.replaceChildren(head, ...zs.map((z) => {
      const row = document.createElement("div");
      row.className = "synth__keymenu-row";
      const name = document.createElement("span");
      name.className = "synth__keymenu-name";
      name.textContent = z.name;
      const sel = document.createElement("select");
      sel.setAttribute("aria-label", `Note for ${z.name}`);
      for (let n = 12; n <= 108; n++) sel.append(new Option(noteName(n), n));
      sel.value = z.root;
      sel.addEventListener("change", () => { closeKeyMenu(); remap(z, +sel.value); });
      row.append(name, sel);
      if (z.raw) row.append(small("Trim", `Trim ${z.name}`, () => { closeKeyMenu(); if (foldBtn.getAttribute("aria-expanded") !== "true") setFold(true); openTrim(z); }));
      const del = small("", `Delete ${z.name}`, () => { closeKeyMenu(); removeZone(z); });
      del.classList.add("synth__iconbtn");
      del.innerHTML = '<svg class="synth__icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>';
      row.append(del);
      return row;
    }));
    keyMenu.hidden = false;
    const r = k.getBoundingClientRect(), rr = root.getBoundingClientRect();
    const w = keyMenu.offsetWidth, h = keyMenu.offsetHeight;
    keyMenu.style.left = `${Math.max(8, Math.min(rr.width - w - 8, r.left - rr.left + r.width / 2 - w / 2))}px`;
    keyMenu.style.top = `${Math.max(8, r.top - rr.top - h - 6)}px`;
    keyMenu.querySelector("select").focus();
    return true;
  }
  function closeKeyMenu() { keyMenu.hidden = true; }
  document.addEventListener("pointerdown", (e) => { if (!keyMenu.hidden && !keyMenu.contains(e.target)) closeKeyMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !keyMenu.hidden) closeKeyMenu(); });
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
    if (!mine() || !settings.qwerty || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    if (e.code === "KeyZ" || e.code === "KeyX") { shiftOctave(e.code === "KeyZ" ? -1 : 1); return; }
    const i = KEYCODES.indexOf(e.code);
    if (i < 0) return;
    e.preventDefault();
    noteOn("k" + e.code, baseNote + i, 100);
  });
  document.addEventListener("keyup", (e) => noteOff("k" + e.code));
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
  // ---------- morph pad ----------
  var morphPad = $("[data-synth-morph-pad]"), morphIn = $("[data-synth-param='morph']");
  function drawMorph() {
    if (!morphPad) return;
    fit(morphPad);
    if ((!morphOn && !talkOn) || !morphProfiles) { morphPad.getContext("2d").clearRect(0, 0, morphPad.width, morphPad.height); return; }
    const g = morphPad.getContext("2d"), W = morphPad.width, H = morphPad.height, dpr = W / morphPad.clientWidth;
    const [pa, pb] = morphProfiles, x = talkOn ? params.talk : morphValue, N = 48, top = 6 * dpr, bot = H - 4 * dpr;
    g.clearRect(0, 0, W, H);
    const db = (v) => Math.max(0, 1 + (20 * Math.log10(v + 1e-9)) / 60);
    const slot = W / N, bw = Math.max(1, slot * 0.62);
    for (let k = 0; k < N; k++) {
      const cx = k * slot + slot / 2, a = db(pa[k]), b = db(pb[k]), m = db(pa[k] * (1 - x) + pb[k] * x);
      // ghosts of the two sounds
      g.fillStyle = "rgba(233,223,196,0.07)";
      g.fillRect(cx - bw / 2, bot - (bot - top) * Math.max(a, b), bw, (bot - top) * Math.max(a, b));
      if (m <= 0) continue;
      const h = (bot - top) * m, grad = g.createLinearGradient(0, bot - h, 0, bot);
      grad.addColorStop(0, specCss(hueK(k, N)));
      grad.addColorStop(1, "rgba(0,0,0,0.2)");
      g.fillStyle = grad;
      g.globalAlpha = 0.55 + 0.45 * m;
      g.fillRect(cx - bw / 2, bot - h, bw, h);
      g.globalAlpha = 1;
    }
    // the handle
    const hx = x * W;
    const glow = g.createLinearGradient(hx - 24 * dpr, 0, hx + 24 * dpr, 0);
    glow.addColorStop(0, "rgba(233,223,196,0)"); glow.addColorStop(0.5, "rgba(233,223,196,0.16)"); glow.addColorStop(1, "rgba(233,223,196,0)");
    g.fillStyle = glow; g.fillRect(hx - 24 * dpr, 0, 48 * dpr, H);
    g.fillStyle = "#efe6cd"; g.fillRect(hx - dpr, 0, 2 * dpr, H);
  }
  function setMorph(v) {
    const i = talkOn ? $("[data-synth-param='talk']") : morphIn;
    i.value = String(Math.round(Math.max(0, Math.min(1, v)) * 100));
    i.dispatchEvent(new Event("input"));
  }
  if (morphPad) {
    const at = (e) => { const r = morphPad.getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
    morphPad.addEventListener("pointerdown", (e) => { if (e.button === 2) return; if (!morphOn && !talkOn) setMode("morph"); morphPad.setPointerCapture(e.pointerId); setMorph(at(e)); wake(); });
    morphPad.addEventListener("pointermove", (e) => { if (morphPad.hasPointerCapture(e.pointerId)) setMorph(at(e)); });
    morphPad.addEventListener("wheel", (e) => { e.preventDefault(); setMorph((talkOn ? params.talk : morphValue) + (e.deltaY + e.deltaX) / 1000); }, { passive: false });
    morphPad.addEventListener("dblclick", () => setMorph(talkOn ? 1 : 0.5));
    new ResizeObserver(() => drawMorph()).observe(morphPad);
  }
  function fit(c) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }
  function shownZone() {
    if (!inst || !inst.zones.length) return null;
    return inst.zones[mapZone];
  }
  function shownZoneB() {
    return inst && inst.zonesB && inst.zonesB.length ? inst.zonesB[Math.min(mapZoneB, inst.zonesB.length - 1)] : null;
  }
  function drawMap() {
    const zone = shownZone(), zb = shownZoneB();
    $$("[data-synth-view='spectrogram']").forEach((b) => { b.disabled = !(zone && zone.spec); });
    mapFor = zone; mapForB = zb;
    if (!zone) { mapImage = mapImageB = null; return; }
    mapImage = imageFor(zone);
    mapImageB = zb ? imageFor(zb) : null;
  }
  function imageFor(zone) {
    if (view === "spectrogram" && zone.spec) return drawSpectrogram(zone);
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
    return off;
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
  // level meter (the strip above the keys) and the scope read the output through two analysers
  const meterCanvas = $("[data-synth-meter]"), td = [new Float32Array(2048), new Float32Array(2048)];
  const lvl = [0, 0], hold = [0, 0], holdT = [0, 0];
  // the volume fader's track shows the output level; the clip light holds for a moment
  const volMeter = $("[data-synth-volmeter]"), clipEl = $("[data-synth-clip]");
  let clipState = 0, clipUntil = 0;
  clipEl.addEventListener("click", () => { clipState = 0; clipUntil = 0; clipEl.className = "synth__clip"; });
  function clipLight(lim, peak) {
    const gr = -20 * Math.log10(Math.max(1e-6, lim)), now = performance.now();
    const s = gr > 3 || peak > 0.97 ? 2 : gr > 0.5 ? 1 : 0;
    if (s >= clipState) { if (s) { clipState = s; clipUntil = now + (s === 2 ? 1500 : 800); } }
    else if (now > clipUntil) clipState = s;
    clipEl.className = "synth__clip" + (clipState === 2 ? " is-red" : clipState === 1 ? " is-amber" : "");
  }
  function drawMeter() {
    fit(meterCanvas);
    const g = meterCanvas.getContext("2d"), W = meterCanvas.width, H = meterCanvas.height;
    g.clearRect(0, 0, W, H);
    if (scopes) for (let c = 0; c < 2; c++) {
      scopes[c].getFloatTimeDomainData(td[c]);
      let pk = 0;
      for (const v of td[c]) pk = Math.max(pk, Math.abs(v));
      const db = 20 * Math.log10(pk + 1e-9), x = Math.max(0, Math.min(1, (db + 48) / 48));
      lvl[c] = x > lvl[c] ? x : lvl[c] * 0.92 + x * 0.08;
      if (x >= hold[c]) { hold[c] = x; holdT[c] = 45; } else if (--holdT[c] < 0) hold[c] *= 0.97;
    }
    // the Vol knob's ring shows the output level: green, yellow as it gets hot, red near the limiter
    const lv = Math.max(lvl[0], lvl[1]), pk = Math.max(hold[0], hold[1]);
    {
      fit(volMeter);
      const vg = volMeter.getContext("2d"), VW = volMeter.width, VH = volMeter.height, grad = vg.createLinearGradient(0, 0, VW, 0);
      vg.clearRect(0, 0, VW, VH);
      grad.addColorStop(0, "#2ecc71"); grad.addColorStop(0.75, "#f1c40f"); grad.addColorStop(0.94, "#ff4d4d");
      vg.fillStyle = grad; vg.globalAlpha = 0.85; vg.fillRect(0, 0, lv * VW, VH); vg.globalAlpha = 1;
      if (pk > 0.01) { vg.fillStyle = pk > 0.94 ? "#ff4d4d" : "rgba(255,255,255,0.7)"; vg.fillRect(Math.min(VW - 2, pk * VW), 0, 2, VH); }
      let peak = 0;
      if (scopes) for (let c = 0; c < 2; c++) for (const v of td[c]) peak = Math.max(peak, Math.abs(v));
      clipLight(meter && meter.lim !== undefined ? meter.lim : 1, peak);
    }
    const rowH = H / 2 - 1;
    for (let c = 0; c < 2; c++) {
      const y = c * (rowH + 2), grad = g.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, "#2ecc71"); grad.addColorStop(0.75, "#f1c40f"); grad.addColorStop(0.94, "#ff4d4d");
      g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(0, y, W, rowH);
      g.fillStyle = grad; g.fillRect(0, y, lvl[c] * W, rowH);
      if (hold[c] > 0.01) { g.fillStyle = hold[c] > 0.94 ? "#ff4d4d" : FG; g.fillRect(Math.min(W - 2, hold[c] * W), y, 2, rowH); }
    }
  }
  function drawScope(m, MW, MH) {
    if (!scopes) return;
    const a = td[0], b = td[1], n = a.length;
    // trigger on a rising zero crossing so the waveform stands still
    let st = 0;
    for (let i = 1; i < n / 2; i++) if (a[i - 1] + b[i - 1] <= 0 && a[i] + b[i] > 0) { st = i; break; }
    const len = Math.min(n - st, 1024);
    let pk = 0.05;
    for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(a[st + i] + b[st + i]) / 2);
    const grad = m.createLinearGradient(0, 0, MW, 0);
    for (let i = 0; i <= 6; i++) grad.addColorStop(i / 6, specCss(i / 6));
    m.strokeStyle = grad;
    m.lineWidth = Math.max(1.5, MW / 500);
    m.beginPath();
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * MW, y = MH / 2 - ((a[st + i] + b[st + i]) / 2 / pk) * MH * 0.42;
      if (i) m.lineTo(x, y); else m.moveTo(x, y);
    }
    m.stroke();
    m.fillStyle = "rgba(255,255,255,0.08)";
    m.fillRect(0, MH / 2, MW, 1);
  }
  // ---------- paint a sound: partials over time, by hand ----------
  {
    const panel = $("[data-synth-paint-panel]"), cv = $("[data-synth-paint-canvas]"), lenSel = $("[data-paint-len]");
    const PP = 64;
    let rows = 200, grid = new Float32Array(rows * PP), painted = 0;
    const resize = (n) => { const g = new Float32Array(n * PP); for (let r = 0; r < Math.min(n, rows); r++) g.set(grid.subarray(r * PP, r * PP + PP), r * PP); grid = g; rows = n; };
    function place() {
      const stage = $(".synth__stage"), ctl = $(".synth__controls");
      panel.style.top = `${stage.offsetTop}px`;
      panel.style.left = `${stage.offsetLeft}px`;
      panel.style.width = `${stage.offsetWidth}px`;
      panel.style.height = `${ctl.offsetTop + ctl.offsetHeight - stage.offsetTop}px`;
    }
    function drawPaint() {
      fit(cv);
      const g = cv.getContext("2d"), W = cv.width, H = cv.height;
      g.fillStyle = "#050506"; g.fillRect(0, 0, W, H);
      const cw = W / rows, ch = H / PP;
      for (let k = 0; k < PP; k++) {
        const [r0, g0, b0] = specAt(hueK(k, PP));
        for (let r = 0; r < rows; r++) {
          const v = grid[r * PP + k];
          if (v <= 0.002) continue;
          g.fillStyle = `rgba(${r0},${g0},${b0},${Math.min(1, v * 1.2)})`;
          g.fillRect(r * cw, H - (k + 1) * ch, Math.ceil(cw), Math.ceil(ch));
        }
      }
      // second marks
      g.fillStyle = "rgba(255,255,255,0.12)";
      for (let s = 1; s < rows / 100; s++) g.fillRect((s * 100 * W) / rows, 0, 1, H);
    }
    function fill(kind) {
      grid.fill(0);
      if (kind === "clear") { drawPaint(); return; }
      for (let r = 0; r < rows; r++) {
        const t = r / rows, envl = Math.min(1, r / 3) * (t > 0.85 ? (1 - t) / 0.15 : 1);
        for (let k = 0; k < PP; k++) if (kind === "saw" || k % 2 === 0) grid[r * PP + k] = envl / (k + 1);
      }
      painted = 1; drawPaint();
    }
    let last = null, erase = false;
    function paintAt(e) {
      const b = cv.getBoundingClientRect(), r = ((e.clientX - b.left) / b.width) * rows, k = (1 - (e.clientY - b.top) / b.height) * PP;
      const pts = last ? Math.ceil(Math.hypot(r - last[0], (k - last[1]) * 3)) + 1 : 1;
      for (let i = 0; i < pts; i++) {
        const t = pts > 1 ? i / (pts - 1) : 1, rr = last ? last[0] + (r - last[0]) * t : r, kk = last ? last[1] + (k - last[1]) * t : k;
        for (let dr = -6; dr <= 6; dr++) for (let dk = -2; dk <= 2; dk++) {
          const R = Math.round(rr + dr), K = Math.round(kk + dk);
          if (R < 0 || R >= rows || K < 0 || K >= PP) continue;
          const w = Math.exp(-(dr * dr) / 18 - (dk * dk) / 1.5) * 0.18, o = R * PP + K;
          grid[o] = erase ? Math.max(0, grid[o] - w * 2) : Math.min(1, grid[o] + w * (1 - grid[o]));
        }
      }
      last = [r, k]; painted = 1;
      drawPaint();
    }
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
    cv.addEventListener("pointerdown", (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); erase = e.button === 2 || e.altKey; last = null; paintAt(e); });
    cv.addEventListener("pointermove", (e) => { if (cv.hasPointerCapture(e.pointerId)) paintAt(e); });
    cv.addEventListener("pointerup", () => { last = null; });
    $$("[data-paint-fill]").forEach((b) => b.addEventListener("click", () => fill(b.dataset.paintFill)));
    lenSel.addEventListener("change", () => { resize(+lenSel.value * 100); drawPaint(); });
    const open = () => { if (editOpen) { editOpen = false; if (editing) closeTrim(); renderZones(); } place(); panel.hidden = false; drawPaint(); };
    $("[data-synth-paint]").addEventListener("click", () => (panel.hidden ? open() : (panel.hidden = true)));
    $("[data-paint-close]").addEventListener("click", () => { panel.hidden = true; });
    window.addEventListener("resize", () => { if (!panel.hidden) { place(); drawPaint(); } });
    let made = 0;
    $("[data-paint-make]").addEventListener("click", () => {
      if (!painted || !grid.some((v) => v > 0.01)) { say("Paint something first."); return; }
      const amps = new Float32Array(rows * PP), ratios = new Float32Array(rows * PP);
      let e = 0;
      for (let i = 0; i < amps.length; i++) { amps[i] = 0.3 * grid[i] * grid[i]; e += amps[i] * amps[i]; ratios[i] = (i % PP) + 1; }
      // hold the middle of a sound that is still going at the end
      let tail = 0; for (let k = 0; k < PP; k++) tail += grid[(rows - 1) * PP + k];
      const zone = { name: `Painted ${++made}`, root: 60, f0: 261.6256, rows, rowMs: 10, partials: PP, amps, ratios, gain: 1, B: 0, model: 2, harmonic: true, lockRatios: Array.from({ length: PP }, (_, k) => k + 1), level: 10 * Math.log10(e / rows + 1e-12), loop: tail > 0.05 ? [Math.round(rows * 0.3), Math.round(rows * 0.8)] : null };
      panel.hidden = true;
      addZones([zone]);
      say(`${zone.name} added to Custom on C4`);
    });
  }

  // ---------- draw ----------
  var drawGain = null, drawing = false;
  var drawBtn = $("[data-synth-draw]"), flatBtn = $("[data-synth-flat]");
  function sendDraw() { post({ type: "param", name: "draw", value: drawGain ? Array.from(drawGain) : null }); if (flatBtn) flatBtn.hidden = !drawGain; }
  function setDraw(arr) { drawGain = arr ? Float32Array.from(arr) : null; sendDraw(); }
  drawBtn.addEventListener("click", () => {
    drawing = !drawing;
    drawBtn.setAttribute("aria-pressed", String(drawing));
    barsCanvas.classList.toggle("is-drawing", drawing);
  });
  flatBtn.addEventListener("click", () => setDraw(null));
  {
    let last = null;
    const barsP = () => (inst && inst.zones.concat(inst.zonesB || []).some((z) => z.partials > 64) ? 128 : 64);
    const paint = (e) => {
      const r = barsCanvas.getBoundingClientRect(), P = barsP();
      const k = Math.max(0, Math.min(P - 1, Math.floor(((e.clientX - r.left) / r.width) * P)));
      const g = Math.max(0, Math.min(2, 2 * (1 - (e.clientY - r.top) / r.height)));
      if (!drawGain) drawGain = new Float32Array(128).fill(1);
      // fill the partials between this point and the last so fast strokes leave no gaps
      if (last) { const [k0, g0] = last, n = Math.abs(k - k0); for (let i = 0; i <= n; i++) { const t = n ? i / n : 1; drawGain[Math.round(k0 + (k - k0) * t)] = g0 + (g - g0) * t; } }
      else drawGain[k] = g;
      last = [k, g];
      sendDraw();
    };
    barsCanvas.addEventListener("pointerdown", (e) => { if (!drawing) return; barsCanvas.setPointerCapture(e.pointerId); last = null; paint(e); wake(); });
    barsCanvas.addEventListener("pointermove", (e) => { if (drawing && barsCanvas.hasPointerCapture(e.pointerId)) paint(e); });
    barsCanvas.addEventListener("pointerup", () => { last = null; });
  }
  function frame() {
    requestAnimationFrame(frame);
    if (AudioCore.idle(root)) return;
    const still = !drawing && !(meter && meter.amps && meter.amps.some((a) => a > 0)) && shown.every((v) => v < 0.002) && lvl[0] < 0.002 && lvl[1] < 0.002 && hold[0] < 0.002 && hold[1] < 0.002;
    if (AudioCore.resting(root, still)) return;
    drawMeter();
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
    if (drawGain || drawing) {
      // the drawn levels: 1 (unchanged) is the middle line
      b.strokeStyle = "rgba(233,223,196,0.25)"; b.setLineDash([4, 4]); b.beginPath(); b.moveTo(0, H / 2); b.lineTo(W, H / 2); b.stroke(); b.setLineDash([]);
      if (drawGain) {
        b.strokeStyle = "#efe6cd"; b.lineWidth = Math.max(1, W / 600); b.beginPath();
        for (let k = 0; k < P; k++) { const x = k * (bw + gap) + gap / 2 + bw / 2, y = H * (1 - drawGain[k] / 2); k ? b.lineTo(x, y) : b.moveTo(x, y); }
        b.stroke(); b.lineWidth = 1;
      }
    }
    fit(mapCanvas);
    const m = mapCanvas.getContext("2d"), MW = mapCanvas.width, MH = mapCanvas.height;
    m.clearRect(0, 0, MW, MH);
    if (view === "scope") { drawScope(m, MW, MH); return; }
    const zone = shownZone();
    if (zone !== mapFor || shownZoneB() !== mapForB) drawMap();
    if (!mapImage || !zone) return;
    m.imageSmoothingEnabled = true;
    // morph: the two sounds cross-faded by the morph amount, like the audio
    const mb = mapImageB ? morphValue : 0;
    m.globalAlpha = 1 - mb;
    m.drawImage(mapImage, 0, 0, MW, MH);
    if (mapImageB) { m.globalAlpha = mb; m.drawImage(mapImageB, 0, 0, MW, MH); }
    m.globalAlpha = 1;
    const len = view === "spectrogram" && zone.spec ? zone.spec.seconds : (zone.rows * zone.rowMs) / 1000;
    const zl = loopOf(zone);
    if (zl) {
      m.fillStyle = FG;
      m.globalAlpha = 0.08;
      const x0 = ((zl[0] * zone.rowMs) / 1000 / len) * MW, x1 = ((zl[1] * zone.rowMs) / 1000 / len) * MW;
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
  // MIDI from other modules (the patch bay's sequencer and color studio)
  AudioCore.register(NAME, {
    midiOut: true,
    midiIn(m) {
      if (m.type === "on") noteOn("q" + m.note, m.note, m.vel || 100);
      else if (m.type === "off") noteOff("q" + m.note);
      else if (m.type === "panic") { [...held.keys()].filter((s) => s[0] === "q").forEach(noteOff); }
    },
  });
  root.classList.add("is-ready");
}
AudioCore.defineType("Resynth", initResynth);
document.querySelectorAll("[data-synth]").forEach((r) => initResynth(r));
