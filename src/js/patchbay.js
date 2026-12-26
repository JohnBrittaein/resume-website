// Patchy Lab on /lab/patch-bay/: every module is a window in a workspace with its jacks in its title bar
// (a Multitrack has a pair on each track). Audio cables run between audio jacks and MIDI cables between
// MIDI jacks; AudioCore does the routing. Click a jack for a list of everything it can connect to, or drag
// from it. Cables are ropes: a chain of points with a little slack and stiffness that windows push aside,
// so they drape around the modules and move live when a window is dragged. A path search on a grid
// picks which way round the windows a new cable starts and how long each cable should be (or, in the
// Grid setting, is drawn as it is). Settings (the gear) are kept for the whole patcher; Learn maps any
// knob, fader, button or menu to a MIDI controller; a map of the workspace shows when it is too tall to
// see at once; saved patches keep everything, the tape included. Undo steps back through cable, window
// and patch changes (Cmd/Ctrl+Z when the patcher was clicked last; inside a module its own undo). Windows move, fold and close; + Module adds another of most modules (each module type has an
// init(root, name) and a template on the page). Layout, instances and the current patch stay in this browser.
document.querySelectorAll("[data-patchbay]").forEach((bar) => {
  const space = document.querySelector("[data-pb-space]"), under = space.querySelector("[data-pb-cables]"), over = space.querySelector("[data-pb-cables-top]");
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const ctx = AudioCore.ctx();
  const lerpExp = (a, b, x) => a * Math.pow(b / a, x);
  const LKEY = "patchbay-layout-3", CKEY = "patchbay-current", SKEY = "patchbay-settings";
  const prefs = { cables: "rope", slack: 40, show: "always", map: "auto", spacing: "roomy", snap: true, midiIn: "" };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(SKEY) || "{}")); } catch {}
  const savePrefs = () => localStorage.setItem(SKEY, JSON.stringify(prefs));
  let GAP = prefs.spacing === "compact" ? 14 : 22;
  // the order windows are packed in, roughly the way signal flows
  const ORDER = ["Sequencer", "AV Color", "Audio In", "MIDI In", "MIDI Out", "Resynth", "Wind Generator", "Delay", "Filter", "Multitrack", "Cassette", "Output", "Roomverb"];
  const WIDTH = { "Audio In": 300, Output: 200, Sequencer: 500, "AV Color": 430, "MIDI In": 300, "MIDI Out": 300, Output: 300, Resynth: "full", "Wind Generator": 600, Delay: 330, Filter: 330, Roomverb: "full", Multitrack: "auto", Cassette: "auto" };
  const MULTI = new Set(["Audio In", "Sequencer", "Resynth", "Wind Generator", "Roomverb", "Delay", "Filter", "Multitrack", "Cassette"]);
  const ROOT_SEL = "[data-synth], [data-wind], [data-roomverb], [data-seq], [data-tape]";
  const jackName = (j) => j.dataset.pbOut || j.dataset.pbIn || j.dataset.pbMout || j.dataset.pbMin;
  const isOutJack = (j) => "pbOut" in j.dataset || "pbMout" in j.dataset;
  const kindOf = (j) => ("pbOut" in j.dataset || "pbIn" in j.dataset ? "audio" : "midi");

  // ---------- Delay, Filter, Output ----------
  const knobs = {}, val = {}, filters = {};
  function bindKnobs(w, name, set) {
    knobs[name] = knobs[name] || {}; val[name] = val[name] || {};
    w.querySelectorAll("[data-pb-knob]").forEach((el) => {
      const k = el.dataset.pbKnob, out = el.querySelector("output");
      knobs[name][k] = AudioCore.knob(el, (v) => { val[name][k] = v; out.textContent = set[k](v); });
      val[name][k] = knobs[name][k].get(); out.textContent = set[k](val[name][k]);
    });
  }
  function initDelay(w, name) {
    const dIn = ctx.createGain(), dOut = ctx.createGain(), dDry = ctx.createGain(), dWet = ctx.createGain();
    const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = "explicit";
    const dl = ctx.createDelay(2), dr = ctx.createDelay(2), fbL = ctx.createGain(), fbR = ctx.createGain(), merge = ctx.createChannelMerger(2);
    dIn.connect(dDry).connect(dOut); dIn.connect(mono).connect(dl);
    dl.connect(fbL).connect(dr); dr.connect(fbR).connect(dl);
    dl.connect(merge, 0, 0); dr.connect(merge, 0, 1); merge.connect(dWet).connect(dOut);
    AudioCore.register(name, { in: dIn, out: dOut });
    bindKnobs(w, name, {
      "delay-time": (v) => { const t = lerpExp(0.03, 1.2, v / 100); dl.delayTime.setTargetAtTime(t, ctx.currentTime, 0.05); dr.delayTime.setTargetAtTime(t, ctx.currentTime, 0.05); return `${Math.round(t * 1000)} ms`; },
      "delay-fb": (v) => { const g = (v / 100) * 0.9; fbL.gain.value = g; fbR.gain.value = g; return `${v}%`; },
      "delay-mix": (v) => { const m = v / 100; dDry.gain.value = Math.cos((m * Math.PI) / 2); dWet.gain.value = Math.sin((m * Math.PI) / 2); return `${v}%`; },
    });
  }
  function initFilter(w, name) {
    const fIn = ctx.createGain(), biq = ctx.createBiquadFilter(), fOut = ctx.createGain();
    fIn.connect(biq).connect(fOut);
    AudioCore.register(name, { in: fIn, out: fOut });
    bindKnobs(w, name, {
      "filter-cut": (v) => { const f = lerpExp(40, 18000, v / 100); biq.frequency.setTargetAtTime(f, ctx.currentTime, 0.02); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} k`; },
      "filter-res": (v) => { biq.Q.value = lerpExp(0.5, 18, v / 100); return `${v}%`; },
    });
    const sel = w.querySelector("[data-pb-ftype]");
    sel.addEventListener("change", () => { biq.type = sel.value; val[name].ftype = sel.value; });
    biq.type = sel.value; val[name].ftype = sel.value; filters[name] = { sel, biq };
  }
  // Audio In: a microphone or an interface input, with the browser's voice processing off
  function initAudioIn(w, name) {
    const gain = ctx.createGain(), out = ctx.createGain(), ana = ctx.createAnalyser(), td2 = new Float32Array(512);
    ana.fftSize = 512; gain.connect(out); gain.connect(ana);
    AudioCore.register(name, { out });
    const sel = w.querySelector("[data-pb-ain]"), meter = w.querySelector("[data-pb-ain-meter]");
    let stream = null, src = null, lvl = 0;
    async function devices() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
      const keep = sel.value, list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
      sel.replaceChildren(new Option("Off", ""), new Option("Default input", "default"), ...list.filter((d) => d.deviceId && d.deviceId !== "default").map((d, i) => new Option(d.label || `Input ${i + 1}`, d.deviceId)));
      sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
    }
    async function open(id) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (src) src.disconnect();
      stream = src = null;
      if (!id) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { sel.options[0].textContent = "No audio input here"; sel.value = ""; return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id === "default" ? undefined : { exact: id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
      } catch { sel.value = ""; sel.options[0].textContent = "Input blocked"; return; }
      await AudioCore.wake();
      src = ctx.createMediaStreamSource(stream); src.connect(gain);
      devices();
    }
    sel.addEventListener("pointerdown", devices);
    sel.addEventListener("change", () => open(sel.value));
    bindKnobs(w, name, { "ain-gain": (v) => { const g = Math.pow(v / 50, 2); gain.gain.setTargetAtTime(g, ctx.currentTime, 0.02); return g ? `${(20 * Math.log10(g)).toFixed(0)} dB` : "-inf"; } });
    (function draw() {
      requestAnimationFrame(draw);
      if (w.hidden || !meter.clientWidth) return;
      ana.getFloatTimeDomainData(td2);
      let pk = 0; for (const x of td2) pk = Math.max(pk, Math.abs(x));
      const lv = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 48) / 48)); lvl = Math.max(lv, lvl * 0.9);
      const W = (meter.width = meter.clientWidth * 2), H = (meter.height = meter.clientHeight * 2), segs = 16, g = meter.getContext("2d"), sw = (W - 4) / segs;
      g.fillStyle = "#0c0c10"; g.fillRect(0, 0, W, H);
      for (let k = 0; k < segs; k++) { const on = (k + 1) / segs <= lvl + 0.001, hot = k >= segs - 2; g.fillStyle = on ? (hot ? "#ff3b2f" : "#34d058") : hot ? "rgba(255,59,47,0.14)" : "rgba(52,208,88,0.12)"; g.fillRect(2 + k * sw + 1, 2, sw - 2, H - 4); }
    })();
  }
  AudioCore.defineType("Audio In", initAudioIn);
  AudioCore.defineType("Delay", initDelay);
  AudioCore.defineType("Filter", initFilter);
  initAudioIn($("[data-pb-win='Audio In']"), "Audio In");
  initDelay($("[data-pb-win='Delay']"), "Delay");
  initFilter($("[data-pb-win='Filter']"), "Filter");
  // Output: a fader for the master and a stereo meter
  const mSplit = ctx.createChannelSplitter(2), meterLR = [ctx.createAnalyser(), ctx.createAnalyser()];
  meterLR.forEach((a, i) => { a.fftSize = 1024; mSplit.connect(a, i); }); AudioCore.master().connect(mSplit);
  {
    const slot = $("[data-pb-ofader]"), cap = slot.firstElementChild, hidden = $("[data-pb-outvol]"), shown = $("[data-pb-outval]");
    let vol = 80;
    const setVol = (v, from) => {
      vol = Math.round(Math.max(0, Math.min(100, v)));
      const g = Math.pow(vol / 100, 2) * 1.5;
      AudioCore.master().gain.setTargetAtTime(g, ctx.currentTime, 0.02);
      cap.style.bottom = `calc(${vol}% - ${vol / 100} * 0.9rem)`; slot.setAttribute("aria-valuenow", vol);
      shown.textContent = g ? `${(20 * Math.log10(g)).toFixed(1)} dB` : "-inf";
      if (from !== "input") hidden.value = vol;
      val.Output = { "out-vol": vol };
    };
    knobs.Output = { "out-vol": { set: (v) => setVol(v), get: () => vol } };
    setVol(80);
    let drag = null;
    slot.addEventListener("pointerdown", (e) => { e.preventDefault(); slot.setPointerCapture(e.pointerId); const r = slot.getBoundingClientRect(); drag = { y: e.clientY, v: e.target === cap ? vol : ((r.bottom - e.clientY) / r.height) * 100, h: r.height }; setVol(drag.v); });
    slot.addEventListener("pointermove", (e) => { if (drag) setVol(drag.v + ((drag.y - e.clientY) / drag.h) * 100); });
    ["pointerup", "pointercancel"].forEach((t) => slot.addEventListener(t, () => { drag = null; }));
    slot.addEventListener("dblclick", () => setVol(80));
    slot.addEventListener("wheel", (e) => { e.preventDefault(); setVol(vol - Math.sign(e.deltaY) * 3); }, { passive: false });
    slot.addEventListener("keydown", (e) => { const d = { ArrowUp: 2, ArrowDown: -2 }[e.key]; if (d) { e.preventDefault(); setVol(vol + d); } });
    slot.addEventListener("ac-set", (e) => setVol(e.detail * 100));
    hidden.addEventListener("input", () => setVol(+hidden.value, "input")); // saved patches set it through here
  }

  // ---------- hardware MIDI: a keyboard or controller in, a synth or DAW out ----------
  const inSel = $("[data-pb-midiin]"), outSel = $("[data-pb-midiout]"), inAct = $("[data-pb-midiin-act]"), outAct = $("[data-pb-midiout-act]");
  let access = null, hwIn = null, hwOut = null;
  const flash = (el) => { el.classList.add("is-on"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("is-on"), 120); };
  async function midiAccess() {
    if (access) return access;
    if (!navigator.requestMIDIAccess) { inSel.options[0].textContent = "No MIDI in this browser"; outSel.options[0].textContent = "No MIDI in this browser"; return null; }
    try { access = await navigator.requestMIDIAccess(); } catch { inSel.options[0].textContent = "MIDI was blocked"; return null; }
    const fillDevs = () => {
      const keepI = inSel.value, keepO = outSel.value;
      inSel.replaceChildren(new Option("None", ""), ...[...access.inputs.values()].map((d) => new Option(d.name, d.id)));
      outSel.replaceChildren(new Option("None", ""), ...[...access.outputs.values()].map((d) => new Option(d.name, d.id)));
      inSel.value = keepI; outSel.value = keepO;
    };
    access.onstatechange = fillDevs; fillDevs();
    return access;
  }
  [inSel, outSel].forEach((s) => s.addEventListener("pointerdown", () => midiAccess()));
  inSel.addEventListener("change", () => {
    if (hwIn) hwIn.onmidimessage = null;
    hwIn = access && inSel.value ? access.inputs.get(inSel.value) : null;
    if (hwIn) hwIn.onmidimessage = (e) => {
      const [st, d1, d2] = e.data, cmd = st & 0xf0, ch = (st & 15) + 1;
      if (cmd === 0x90 && d2 > 0) AudioCore.midi("MIDI In", { type: "on", note: d1, vel: d2, ch });
      else if (cmd === 0x80 || cmd === 0x90) AudioCore.midi("MIDI In", { type: "off", note: d1, ch });
      else if (cmd === 0xb0) AudioCore.midi("MIDI In", { type: "cc", cc: d1, value: d2, ch });
      else return;
      flash(inAct);
    };
  });
  outSel.addEventListener("change", () => { hwOut = access && outSel.value ? access.outputs.get(outSel.value) : null; });
  AudioCore.register("MIDI In", { midiOut: true });
  AudioCore.register("MIDI Out", {
    midiIn(m) {
      if (!hwOut) return;
      const ch = Math.max(0, Math.min(15, (m.ch || 1) - 1));
      if (m.type === "on") hwOut.send([0x90 | ch, m.note & 127, (m.vel || 100) & 127]);
      else if (m.type === "off") hwOut.send([0x80 | ch, m.note & 127, 0]);
      else if (m.type === "cc") hwOut.send([0xb0 | ch, m.cc & 127, m.value & 127]);
      else if (m.type === "panic") for (let c = 0; c < 16; c++) hwOut.send([0xb0 | c, 123, 0]);
      flash(outAct);
    },
  });

  // ---------- transport ----------
  const playBtn = $("[data-pb-play]"), bpmIn = $("[data-pb-bpm]");
  playBtn.addEventListener("click", () => { AudioCore.wake(); openInstruments(); AudioCore.play(); });
  bpmIn.addEventListener("change", () => AudioCore.setBpm(+bpmIn.value || 110));
  AudioCore.onTransport((t) => { playBtn.setAttribute("aria-pressed", String(t.playing)); playBtn.textContent = t.playing ? "Stop" : "Play"; bpmIn.value = Math.round(t.bpm); });

  // ---------- windows ----------
  const wins = {};
  let z = 10, layout = { wins: {}, over: false };
  try { const s = JSON.parse(localStorage.getItem(LKEY) || "null"); if (s && s.wins) layout = s; } catch {}
  const narrow = () => space.clientWidth < 900;
  const saveLayout = () => localStorage.setItem(LKEY, JSON.stringify(layout));
  const st = (n) => (layout.wins[n] = layout.wins[n] || {});
  const shown = () => Object.keys(wins).filter((n) => !wins[n].hidden);
  function fit() {
    let b = 0;
    for (const w of Object.values(wins)) if (!w.hidden) b = Math.max(b, w.offsetTop + w.offsetHeight);
    space.style.height = b + GAP + "px";
    draw();
  }
  function setupWindow(name, w) {
    wins[name] = w; st(name).type = w.dataset.pbType;
    const head = w.querySelector("[data-pb-drag]");
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".pb__jack, button") || narrow()) return;
      e.preventDefault(); head.setPointerCapture(e.pointerId);
      w.style.zIndex = ++z;
      const sx = e.clientX, sy = e.clientY, ox = w.offsetLeft, oy = w.offsetTop;
      let moved = false;
      const move = (ev) => {
        if (!moved) { moved = true; remember(); }
        const snap = (v) => (prefs.snap ? Math.round(v / 10) * 10 : Math.round(v));
        const x = Math.max(0, Math.min(space.clientWidth - w.offsetWidth, snap(ox + ev.clientX - sx)));
        const y = Math.max(0, snap(oy + ev.clientY - sy));
        put(name, x, y); fit();
      };
      const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); saveLayout(); };
      head.addEventListener("pointermove", move); head.addEventListener("pointerup", up);
    });
    const fold = w.querySelector("[data-pb-fold]"), close = w.querySelector("[data-pb-close]");
    fold.addEventListener("click", () => { remember(); const f = !w.classList.contains("is-folded"); w.classList.toggle("is-folded", f); fold.setAttribute("aria-pressed", String(f)); st(name).fold = f; saveLayout(); fit(); });
    if (close) close.addEventListener("click", () => closeWin(name));
    w.addEventListener("pointerenter", () => { hot = name; draw(); });
    w.addEventListener("pointerleave", () => { if (hot === name) { hot = null; draw(); } });
    new ResizeObserver(() => fit()).observe(w);
  }
  function sizeWin(n, W) {
    const w = wins[n], pref = WIDTH[w.dataset.pbType] || 400;
    w.style.maxWidth = W + "px";
    if (narrow()) { w.style.width = W + "px"; return W; }
    if (pref === "auto") { w.style.width = "max-content"; return w.offsetWidth; }
    const wd = pref === "full" ? W : Math.min(pref, W);
    w.style.width = wd + "px";
    return wd;
  }
  function put(n, x, y) {
    wins[n].style.left = x + "px"; wins[n].style.top = y + "px";
    if (!narrow()) Object.assign(st(n), { x, y });
  }
  // the highest free spot (then the leftmost) where a window of this size fits
  function spot(wd, h, placed, W) {
    const xs = [0, ...placed.map((r) => r.x + r.w + GAP)].filter((x) => x + wd <= W + 0.5), ys = [0, ...placed.map((r) => r.y + r.h + GAP)];
    let best = null;
    for (const y of ys) for (const x of xs) {
      if (best && (y > best.y || (y === best.y && x >= best.x))) continue;
      if (placed.some((r) => x < r.x + r.w + GAP && r.x < x + wd + GAP && y < r.y + r.h + GAP && r.y < y + h + GAP)) continue;
      best = { x, y };
    }
    return best || { x: 0, y: Math.max(0, ...placed.map((r) => r.y + r.h + GAP)) };
  }
  const rect = (n) => ({ x: wins[n].offsetLeft, y: wins[n].offsetTop, w: wins[n].offsetWidth, h: wins[n].offsetHeight });
  const rank = (n) => { const t = wins[n].dataset.pbType, i = ORDER.indexOf(t), m = n.match(/ (\d+)$/); return (i < 0 ? 99 : i) * 100 + (m && n !== t ? +m[1] : 1); };
  function tidy() {
    remember();
    const W = space.clientWidth, placed = [];
    for (const n of shown().sort((a, b) => rank(a) - rank(b))) {
      const wd = sizeWin(n, W), h = wins[n].offsetHeight;
      const p = narrow() ? { x: 0, y: placed.reduce((m, r) => Math.max(m, r.y + r.h + GAP), 0) } : spot(wd, h, placed, W);
      put(n, p.x, p.y); placed.push({ x: p.x, y: p.y, w: wd, h });
    }
    fit(); saveLayout();
  }
  function placeNew(n) {
    const W = space.clientWidth, wd = sizeWin(n, W), h = wins[n].offsetHeight;
    const placed = shown().filter((m) => m !== n).map(rect);
    const p = narrow() ? { x: 0, y: placed.reduce((m, r) => Math.max(m, r.y + r.h + GAP), 0) } : spot(wd, h, placed, W);
    put(n, p.x, p.y); wins[n].style.zIndex = ++z; fit(); saveLayout();
  }
  function restoreLayout() {
    for (const [n, w] of Object.entries(wins)) { const s = layout.wins[n] || {}; w.hidden = !!s.hidden; w.classList.toggle("is-folded", !!s.fold); w.querySelector("[data-pb-fold]").setAttribute("aria-pressed", String(!!s.fold)); }
    const W = space.clientWidth, known = shown().filter((n) => layout.wins[n] && layout.wins[n].x != null);
    if (narrow() || !known.length) return tidy();
    for (const n of known) { sizeWin(n, W); put(n, Math.min(layout.wins[n].x, Math.max(0, W - wins[n].offsetWidth)), layout.wins[n].y); }
    shown().filter((n) => !known.includes(n)).forEach(placeNew);
    fit();
  }
  // ---------- instances ----------
  const freeName = (type) => { if (!wins[type]) return type; let i = 2; while (wins[`${type} ${i}`]) i++; return `${type} ${i}`; };
  function instantiate(type, name) {
    const tpl = document.querySelector(`template[data-pb-tpl="${type}"]`); if (!tpl || wins[name]) return wins[name] || null;
    const box = document.createElement("div"); box.innerHTML = tpl.innerHTML.split("__PBNAME__").join(name);
    const w = box.firstElementChild;
    w.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
    w.querySelectorAll("[aria-labelledby]").forEach((e) => e.removeAttribute("aria-labelledby"));
    space.append(w); setupWindow(name, w);
    const init = AudioCore.types[type];
    if (init) init(type === "Delay" || type === "Filter" || type === "Audio In" ? w : w.querySelector(ROOT_SEL), name);
    if (opened) w.querySelectorAll("[data-roomverb]").forEach((r) => r.dispatchEvent(new Event("ac-open")));
    return w;
  }
  function show(n) { remember(); wins[n].hidden = false; st(n).hidden = false; placeNew(n); fillAdd(); }
  function openType(type) {
    remember();
    let n = Object.keys(wins).find((k) => wins[k].dataset.pbType === type && wins[k].hidden);
    if (n) show(n);
    else if (MULTI.has(type)) { n = freeName(type); instantiate(type, n); placeNew(n); fillAdd(); }
    if (n) wins[n].scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function closeWin(n) {
    remember();
    const w = wins[n], mine = new Set([...w.querySelectorAll(".pb__jack")].map(jackName));
    w.hidden = true; st(n).hidden = true;
    cables = cables.filter(([f, t]) => !mine.has(f) && !mine.has(t)); midi = midi.filter(([f, t]) => !mine.has(f) && !mine.has(t));
    if (menuJack && w.contains(menuJack)) closeMenu();
    patchSel.value = "custom"; apply(); fit(); saveLayout(); fillAdd();
  }
  const addSel = $("[data-pb-add]");
  function fillAdd() {
    const types = ORDER.filter((t) => MULTI.has(t) || Object.values(wins).some((w) => w.dataset.pbType === t && w.hidden));
    addSel.replaceChildren(new Option("+ Module", ""), ...types.map((t) => new Option(t, t)));
    addSel.value = "";
  }
  addSel.addEventListener("change", () => { const t = addSel.value; addSel.value = ""; if (t) openType(t); });
  $("[data-pb-tidy]").addEventListener("click", tidy);

  // ---------- cables ----------
  const COLORS = ["#ffb070", "#8fd3ff", "#b8f07a", "#ff8fb8", "#ffe27a", "#9ff0e0"];
  const MIDI_COLOR = "#c792ff";
  let cables = [], midi = [], temp = null, hot = null, menuJack = null;
  const ATTR = { audio: ["data-pb-out", "data-pb-in"], midi: ["data-pb-mout", "data-pb-min"] };
  const jackEl = (attr, n) => space.querySelector(`[${attr}="${CSS.escape(n)}"]`);
  const jackPos = (el) => {
    if (!el || el.closest(".pb__win[hidden]")) return null;
    const r = el.getBoundingClientRect(), rr = space.getBoundingClientRect();
    return [r.left - rr.left + r.width / 2, r.top - rr.top + r.height / 2];
  };
  const ptr = (e) => { const r = space.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  // cables leave outputs to the right and enter inputs from the left, sagging a little; the bends stay inside the workspace
  const curve = ([x1, y1], [x2, y2]) => { const W = space.clientWidth, dx = Math.min(160, Math.max(50, Math.abs(x2 - x1) * 0.45)), sag = 40 + Math.abs(x2 - x1) * 0.06, c1 = Math.min(W - 4, x1 + dx), c2 = Math.max(4, x2 - dx); return `M ${x1} ${y1} C ${c1} ${y1 + sag}, ${c2} ${y2 + sag}, ${x2} ${y2}`; };
  function draw(full = true) {
    const W = space.clientWidth, H = space.clientHeight;
    under.setAttribute("viewBox", `0 0 ${W} ${H}`); over.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const lo = [], hi = [];
    const hotJacks = hot && wins[hot] ? new Set([...wins[hot].querySelectorAll(".pb__jack")].map(jackName)) : null, menuName = menuJack ? jackName(menuJack) : null;
    const sig = routeSig();
    // routes are searched once the layout has held still for a moment
    if (sig !== routedFor && sig !== routePending) { routePending = sig; clearTimeout(routeT); routeT = setTimeout(() => { computeRoutes(); routedFor = sig; routeVer++; if (prefs.cables === "rope") wake(); else draw(); }, 140); }
    if (prefs.cables === "rope") { syncRopes(); if (full) wake(); }
    const add = (from, to, kind, color) => {
      const key = `${kind}|${from}|${to}`;
      let d;
      if (prefs.cables === "grid") {
        const a = jackPos(jackEl(ATTR[kind][0], from)), b = jackPos(jackEl(ATTR[kind][1], to)); if (!a || !b) return;
        const rt = sig === routedFor && routes[key];
        d = rt ? roundedPath(rt) : curve(a, b);
      } else {
        const rope = ropes.get(key); if (!rope || !rope.on) return;
        d = smooth(rope.p);
      }
      const lit = (hotJacks && (hotJacks.has(from) || hotJacks.has(to))) || from === menuName || to === menuName;
      if (prefs.show === "hover" && !lit) return;
      (lit ? hi : lo).push(`<path class="pb__cable${kind === "midi" ? " pb__cable--midi" : ""}${lit ? " is-lit" : ""}" d="${d}" stroke="${color}"><title>${kind === "midi" ? "MIDI: " : ""}${from} to ${to}</title></path>`);
    };
    cables.forEach(([f, t], i) => add(f, t, "audio", COLORS[i % COLORS.length]));
    midi.forEach(([f, t]) => add(f, t, "midi", MIDI_COLOR));
    if (temp) hi.push(`<path class="pb__cable pb__cable--temp is-lit" d="${curve(temp.a, temp.b)}" stroke="${temp.kind === "midi" ? MIDI_COLOR : "#efe6cd"}"/>`);
    under.innerHTML = ""; over.innerHTML = lo.join("") + hi.join("");
    drawMap();
    if (!full) return;
    const used = new Set([...cables, ...midi].flatMap(([f, t]) => [`o:${f}`, `i:${t}`]));
    space.querySelectorAll(".pb__jack").forEach((j) => j.classList.toggle("is-used", used.has(`${isOutJack(j) ? "o" : "i"}:${jackName(j)}`)));
    const live = AudioCore.modules();
    space.querySelectorAll("[data-pb-live]").forEach((d) => d.classList.toggle("is-on", d.dataset.pbLive === "Output" || live.includes(d.dataset.pbLive)));
  }
  // ---------- cable routing ----------
  // Each cable leaves its jack upward to just above its window, then takes the cheapest path on a 7 px grid
  // to just above the other window: windows are walls, turns cost a little, and lanes other cables already
  // use cost a little too, so cables spread out instead of piling up. Corners are rounded.
  const CELL = 7, PAD = 4;
  let routes = {}, routedFor = "", routePending = "", routeVer = 0, routeT = 0, buf = null;
  const routeSig = () => {
    const r = shown().map((n) => { const w = wins[n]; return `${w.offsetLeft},${w.offsetTop},${w.offsetWidth},${w.offsetHeight}`; }).join(";");
    const ends = [...cables.map((c) => ["audio", ...c]), ...midi.map((c) => ["midi", ...c])].map(([k, f, t]) => { const a = jackPos(jackEl(ATTR[k][0], f)), b = jackPos(jackEl(ATTR[k][1], t)); return `${k}${f}>${t}@${a && a.map(Math.round)}/${b && b.map(Math.round)}`; }).join(";");
    return `${space.clientWidth}x${space.clientHeight}|${r}|${ends}`;
  };
  function computeRoutes() {
    const W = space.clientWidth, H = space.clientHeight, ox = -PAD * CELL, oy = -PAD * CELL;
    const cols = Math.ceil(W / CELL) + 2 * PAD, rows = Math.ceil(H / CELL) + 2 * PAD, N = cols * rows;
    const wall = new Uint8Array(N), used = new Uint8Array(N);
    for (const n of shown()) {
      const w = wins[n], x0 = w.offsetLeft, y0 = w.offsetTop, x1 = x0 + w.offsetWidth, y1 = y0 + w.offsetHeight;
      for (let r = Math.max(0, Math.floor((y0 - oy) / CELL)); r < Math.min(rows, Math.ceil((y1 - oy) / CELL)); r++) {
        const cy = oy + (r + 0.5) * CELL; if (cy < y0 - 1 || cy > y1 + 1) continue;
        for (let c = Math.max(0, Math.floor((x0 - ox) / CELL)); c < Math.min(cols, Math.ceil((x1 - ox) / CELL)); c++) { const cx = ox + (c + 0.5) * CELL; if (cx >= x0 - 1 && cx <= x1 + 1) wall[r * cols + c] = 1; }
      }
    }
    if (!buf || buf.n < N * 4) buf = { n: N * 4, g: new Float32Array(N * 4), prev: new Int32Array(N * 4), heapF: new Float32Array(N * 4), heapS: new Int32Array(N * 4) };
    const cellOf = (x, y) => [Math.max(0, Math.min(cols - 1, Math.floor((x - ox) / CELL))), Math.max(0, Math.min(rows - 1, Math.floor((y - oy) / CELL)))];
    const center = (i) => [ox + ((i % cols) + 0.5) * CELL, oy + (Math.floor(i / cols) + 0.5) * CELL];
    const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    function search(s, g) {
      const { g: G, prev, heapF, heapS } = buf, si = s[1] * cols + s[0], gi = g[1] * cols + g[0];
      G.fill(Infinity, 0, N * 4); let hn = 0;
      const push = (f, st) => { let i = hn++; while (i > 0) { const pi = (i - 1) >> 1; if (heapF[pi] <= f) break; heapF[i] = heapF[pi]; heapS[i] = heapS[pi]; i = pi; } heapF[i] = f; heapS[i] = st; };
      const pop = () => { const top = heapS[0], f = heapF[--hn], st = heapS[hn]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && heapF[c + 1] < heapF[c]) c++; if (heapF[c] >= f) break; heapF[i] = heapF[c]; heapS[i] = heapS[c]; i = c; } heapF[i] = f; heapS[i] = st; return top; };
      const hx = g[0], hy = g[1], h = (i) => Math.abs((i % cols) - hx) + Math.abs(Math.floor(i / cols) - hy);
      G[si * 4] = 0; prev[si * 4] = -1; push(h(si), si * 4);
      let guard = 0;
      while (hn && guard++ < 400000) {
        const st = pop(), i = st >> 2, d = st & 3, gc = G[st];
        if (i === gi) { const out = []; for (let k = st; k >= 0; k = prev[k]) out.push(k >> 2); return out.reverse(); }
        const x = i % cols, y = (i - x) / cols;
        for (let nd = 0; nd < 4; nd++) {
          if (nd === (d + 2) % 4) continue;
          const nx = x + DX[nd], ny = y + DY[nd]; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const ni = ny * cols + nx; if (wall[ni] && ni !== gi) continue;
          const ns = ni * 4 + nd, cost = gc + 1 + (nd !== d ? 4 : 0) + used[ni] * 2;
          if (cost < G[ns]) { G[ns] = cost; prev[ns] = st; push(cost + h(ni), ns); }
        }
      }
      return null;
    }
    const out = {};
    for (const [kind, from, to] of [...cables.map((c) => ["audio", ...c]), ...midi.map((c) => ["midi", ...c])]) {
      const ja = jackEl(ATTR[kind][0], from), jb = jackEl(ATTR[kind][1], to), a = jackPos(ja), b = jackPos(jb);
      if (!a || !b) continue;
      const wa = ja.closest("[data-pb-win]"), wb = jb.closest("[data-pb-win]");
      const sa = [a[0], wa.offsetTop - GAP / 2], sb = [b[0], wb.offsetTop - GAP / 2];
      const cells = search(cellOf(...sa), cellOf(...sb));
      if (!cells) continue;
      cells.forEach((i) => { if (used[i] < 250) used[i] += 1; });
      // corners only, then the first and last runs moved onto the jacks' own lines
      const c = [];
      for (let k = 0; k < cells.length; k++) {
        if (k === 0 || k === cells.length - 1) { c.push(center(cells[k])); continue; }
        const [x0, y0] = center(cells[k - 1]), [x1, y1] = center(cells[k]), [x2, y2] = center(cells[k + 1]);
        if ((x0 === x1) !== (x1 === x2) || (y0 === y1) !== (y1 === y2)) c.push([x1, y1]);
      }
      if (c.length === 1) c.push(c[0].slice());
      const vert = (p, q) => Math.abs(p[0] - q[0]) < 0.5;
      if (vert(c[0], c[1])) c[1][0] = sa[0]; else c[1][1] = sa[1];
      c[0] = sa.slice();
      const L = c.length - 1;
      if (L >= 2) { if (vert(c[L], c[L - 1])) c[L - 1][0] = sb[0]; else c[L - 1][1] = sb[1]; }
      c[L] = sb.slice();
      if (L === 1 && !vert(c[0], c[1]) && Math.abs(c[0][1] - c[1][1]) > 0.5) c.splice(1, 0, [c[0][0], c[1][1]]);
      out[`${kind}|${from}|${to}`] = [a, ...c, b];
    }
    routes = out;
  }
  // ---------- ropes ----------
  const ropes = new Map(), M = 8; // M: how far a rope keeps off a window's edge
  const polyLen = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
  const resample = (pts, n) => {
    const L = polyLen(pts), out = []; let seg = 1, acc = 0;
    for (let k = 0; k < n; k++) {
      const want = (L * k) / (n - 1);
      while (seg < pts.length - 1 && acc + Math.hypot(pts[seg][0] - pts[seg - 1][0], pts[seg][1] - pts[seg - 1][1]) < want) { acc += Math.hypot(pts[seg][0] - pts[seg - 1][0], pts[seg][1] - pts[seg - 1][1]); seg++; }
      const [x0, y0] = pts[seg - 1], [x1, y1] = pts[seg], l = Math.hypot(x1 - x0, y1 - y0) || 1, t = Math.max(0, Math.min(1, (want - acc) / l));
      out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
    return out;
  };
  const roundedPath = (pts) => {
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
      const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy), r = Math.min(9, l1 / 2, l2 / 2);
      if (!l1 || !l2) continue;
      d += ` L ${(cx - ((cx - px) / l1) * r).toFixed(1)} ${(cy - ((cy - py) / l1) * r).toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${(cx + ((nx - cx) / l2) * r).toFixed(1)} ${(cy + ((ny - cy) / l2) * r).toFixed(1)}`;
    }
    const e = pts[pts.length - 1];
    return d + ` L ${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
  };
  const slackK = () => 1.02 + (prefs.slack / 100) * 0.25;
  const smooth = (pts) => {
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) d += ` Q ${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${((pts[i][0] + pts[i + 1][0]) / 2).toFixed(1)} ${((pts[i][1] + pts[i + 1][1]) / 2).toFixed(1)}`;
    const e = pts[pts.length - 1];
    return d + ` L ${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
  };
  // the four fixed points of a rope: each jack, and just above its window where the cable comes out
  function pins(kind, from, to) {
    const ja = jackEl(ATTR[kind][0], from), jb = jackEl(ATTR[kind][1], to), a = jackPos(ja), b = jackPos(jb);
    if (!a || !b) return null;
    const wa = ja.closest("[data-pb-win]"), wb = jb.closest("[data-pb-win]");
    return [a, [a[0], wa.offsetTop - GAP / 2], [b[0], wb.offsetTop - GAP / 2], b];
  }
  function syncRopes() {
    const keep = new Set();
    for (const [kind, list] of [["audio", cables], ["midi", midi]]) for (const [from, to] of list) {
      const key = `${kind}|${from}|${to}`, pn = pins(kind, from, to); keep.add(key);
      let r = ropes.get(key);
      if (!pn) { if (r) r.on = false; continue; }
      if (!r) {
        // a new rope lies along the routed path (or the plain curve until the route is ready), with some slack
        const base = (routes[key] && routes[key].length > 1 ? routes[key] : [pn[0], pn[1], pn[2], pn[3]]);
        const len = polyLen(base), n = Math.max(8, Math.min(90, Math.round(len / 16)));
        const pts = resample(base, n);
        r = { kind, from, to, p: pts, o: pts.map((q) => q.slice()), rest: len * slackK(), n, seeded: !!routes[key] };
        ropes.set(key, r);
      }
      // made before its route was ready: take the route's shape once, as soon as it is
      if (!r.seeded && routes[key] && routes[key].length > 1) { const len = polyLen(routes[key]); r.p = resample(routes[key], Math.max(8, Math.min(90, Math.round(len / 16)))); r.o = r.p.map((q) => q.slice()); r.rest = len * slackK(); r.seeded = true; }
      r.on = true; r.pins = pn;
    }
    for (const k of [...ropes.keys()]) if (!keep.has(k)) ropes.delete(k);
  }
  let simOn = false, quiet = 0;
  function wake() { if (prefs.cables !== "rope") return; quiet = 0; if (!simOn) { simOn = true; requestAnimationFrame(tick); } }
  function tick() {
    if (!simOn) return;
    const moved = stepRopes();
    draw(false);
    quiet = moved < 0.15 ? quiet + 1 : 0;
    if (quiet > 45) { simOn = false; return; }
    requestAnimationFrame(tick);
  }
  function stepRopes() {
    const W = space.clientWidth, H = space.clientHeight;
    const boxes = shown().map((n) => { const w = wins[n]; return [w.offsetLeft - M, w.offsetTop - M, w.offsetLeft + w.offsetWidth + M, w.offsetTop + w.offsetHeight + M]; });
    let moved = 0;
    for (const r of ropes.values()) {
      if (!r.on) continue;
      const pn = r.pins, P = r.p, O = r.o, n = P.length;
      // length: what the routed path needs, never shorter than the straight way between the exits
      const want = Math.max((routes[`${r.kind}|${r.from}|${r.to}`] ? polyLen(routes[`${r.kind}|${r.from}|${r.to}`]) : r.rest) * slackK(), polyLen(pn) * 1.03);
      r.rest += (want - r.rest) * 0.06;
      // too few or too many points for its length: resample along its current shape (no jump)
      const ideal = Math.max(8, Math.min(90, Math.round(r.rest / 16)));
      if (ideal > n * 1.5 || ideal < n * 0.6) { r.p = resample(P, ideal); r.o = r.p.map((q) => q.slice()); continue; }
      const route = routes[`${r.kind}|${r.from}|${r.to}`];
      if (!route || route.length < 2) r.g = null;
      else if (r.gv !== routeVer || !r.g || r.g.length !== n) { r.g = resample(route, n); r.gv = routeVer; }
      P[0] = pn[0].slice(); P[1] = pn[1].slice(); P[n - 2] = pn[2].slice(); P[n - 1] = pn[3].slice();
      for (const k of [0, 1, n - 2, n - 1]) O[k] = P[k].slice();
      for (let i = 2; i < n - 2; i++) {
        const vx = (P[i][0] - O[i][0]) * 0.86, vy = (P[i][1] - O[i][1]) * 0.86;
        O[i][0] = P[i][0]; O[i][1] = P[i][1];
        P[i][0] += vx; P[i][1] += vy + 0.02 + (prefs.slack / 100) * 0.1;
        // lean toward the route through the gaps: loose enough to look like a cable, firm enough to stay off the modules
        if (r.g && r.g[i]) { P[i][0] += (r.g[i][0] - P[i][0]) * 0.035; P[i][1] += (r.g[i][1] - P[i][1]) * 0.035; }
      }
      const seg = r.rest / (n - 1);
      for (let it = 0; it < 10; it++) {
        // keep the links from stretching (slack is allowed)
        for (let i = 1; i < n - 2; i++) {
          const a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1e-6;
          if (d <= seg) continue;
          const f = (d - seg) / d, fa = i <= 1 ? 0 : i + 1 >= n - 2 ? 1 : 0.5, fb = 1 - fa;
          a[0] += dx * f * fa; a[1] += dy * f * fa; b[0] -= dx * f * fb; b[1] -= dy * f * fb;
        }
        // a little stiffness, so it bends like a cable rather than folding
        for (let i = 2; i < n - 2; i++) { const m0 = (P[i - 1][0] + P[i + 1][0]) / 2, m1 = (P[i - 1][1] + P[i + 1][1]) / 2; P[i][0] += (m0 - P[i][0]) * 0.12; P[i][1] += (m1 - P[i][1]) * 0.12; }
        // windows push it out of the way, to their nearest edge
        for (let i = 2; i < n - 2; i++) {
          const q = P[i];
          for (const [x0, y0, x1, y1] of boxes) {
            if (q[0] <= x0 || q[0] >= x1 || q[1] <= y0 || q[1] >= y1) continue;
            const l = q[0] - x0, rr = x1 - q[0], t = q[1] - y0, bt = y1 - q[1], m = Math.min(l, rr, t, bt);
            if (m === l) q[0] = x0; else if (m === rr) q[0] = x1; else if (m === t) q[1] = y0; else q[1] = y1;
          }
          q[0] = Math.max(-PAD * CELL + 3, Math.min(W + PAD * CELL - 3, q[0])); q[1] = Math.max(-PAD * CELL + 3, Math.min(H + PAD * CELL, q[1]));
        }
      }
      for (let i = 2; i < n - 2; i++) moved = Math.max(moved, Math.abs(P[i][0] - O[i][0]) + Math.abs(P[i][1] - O[i][1]));
    }
    return moved;
  }
  function apply() {
    AudioCore.setCables(cables, midi); draw();
    localStorage.setItem(CKEY, JSON.stringify({ sel: patchSel.value, cables, midi }));
  }
  const connect = (kind, from, to) => {
    const list = kind === "midi" ? midi : cables;
    if (!from || !to || from === to || list.some(([f, t]) => f === from && t === to)) return;
    remember(); list.push([from, to]); patchSel.value = "custom";
  };
  // a click on a jack opens its list; a drag draws a cable (out of an input: moves or unplugs the cable in it)
  space.addEventListener("pointerdown", (e) => {
    const j = e.target.closest(".pb__jack"); if (!j) return;
    e.preventDefault(); e.stopPropagation(); AudioCore.wake(); openInstruments();
    const sx = e.clientX, sy = e.clientY;
    const end = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
    const mv = (ev) => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; end(); closeMenu(); dragFrom(j, ev); };
    const up = () => { end(); if (menuJack === j) closeMenu(); else openMenu(j); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  });
  function dragFrom(j, e) {
    const kind = kindOf(j), name = jackName(j);
    if (isOutJack(j)) return startCable(kind, name, null, e);
    const list = kind === "midi" ? midi : cables, i = list.map((c) => c[1]).lastIndexOf(name);
    if (i >= 0) { remember(); const from = list.splice(i, 1)[0][0]; patchSel.value = "custom"; apply(); return startCable(kind, from, null, e); }
    startCable(kind, null, name, e);
  }
  function startCable(kind, from, to, e) {
    const fwd = from != null, fixed = jackPos(jackEl(ATTR[kind][fwd ? 0 : 1], fwd ? from : to));
    if (!fixed) return;
    temp = { kind, a: fwd ? fixed : ptr(e), b: fwd ? ptr(e) : fixed };
    const seek = ATTR[kind][fwd ? 1 : 0];
    space.dataset.seek = seek; draw();
    // near the top or bottom of the window the page scrolls, so a cable can reach a jack that is off screen
    let last = e, raf = 0;
    const follow = () => { const p = ptr(last); if (fwd) temp.b = p; else temp.a = p; draw(); };
    const tick = () => {
      const y = last.clientY, edge = 70, v = y < edge ? -(edge - y) / 3 : y > innerHeight - edge ? (y - (innerHeight - edge)) / 3 : 0;
      if (v) { window.scrollBy(0, v); follow(); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev) => { last = ev; follow(); };
    const up = (ev) => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const tgt = document.elementFromPoint(ev.clientX, ev.clientY), jack = tgt && tgt.closest(`[${seek}]`);
      temp = null; delete space.dataset.seek;
      if (jack) connect(kind, fwd ? from : jack.getAttribute(seek), fwd ? jack.getAttribute(seek) : to);
      apply();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  // the jack list: everything this jack can connect to, ticked where a cable already runs
  const menu = document.createElement("div"); menu.className = "pb__menu"; menu.hidden = true; space.append(menu);
  function openMenu(j) { menuJack = j; renderMenu(); }
  function closeMenu() { if (!menuJack) return; menu.hidden = true; menuJack = null; draw(); }
  function renderMenu() {
    const j = menuJack, out = isOutJack(j), kind = kindOf(j), me = jackName(j), attr = ATTR[kind][out ? 1 : 0];
    const names = [...new Set([...space.querySelectorAll(`[${attr}]`)].filter((e) => !e.closest(".pb__win[hidden]")).map((e) => e.getAttribute(attr)))].filter((n) => n !== me);
    const list = kind === "midi" ? midi : cables, has = (n) => list.some(([f, t]) => (out ? f === me && t === n : f === n && t === me));
    menu.innerHTML = `<p class="pb__menu-h">${me} ${kind === "midi" ? "MIDI " : ""}${out ? "out \u2192" : "in \u2190"}</p>` +
      (names.length ? names.map((n) => `<button type="button" class="pb__menu-i" data-n="${n}" aria-pressed="${has(n)}">${n}</button>`).join("") : `<p class="pb__menu-h">\u2014</p>`);
    menu.hidden = false;
    const r = j.getBoundingClientRect(), s = space.getBoundingClientRect(), mw = menu.offsetWidth;
    menu.style.left = Math.max(0, Math.min(r.left - s.left + r.width / 2 - mw / 2, s.width - mw)) + "px";
    menu.style.top = r.bottom - s.top + 6 + "px";
    draw();
  }
  menu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-n]"); if (!b || !menuJack) return;
    const out = isOutJack(menuJack), kind = kindOf(menuJack), me = jackName(menuJack), n = b.dataset.n, list = kind === "midi" ? midi : cables;
    const [from, to] = out ? [me, n] : [n, me], i = list.findIndex(([f, t]) => f === from && t === to);
    if (i >= 0) { remember(); list.splice(i, 1); patchSel.value = "custom"; } else connect(kind, from, to);
    apply(); renderMenu();
  });
  document.addEventListener("pointerdown", (e) => { if (menuJack && !e.target.closest(".pb__menu, .pb__jack")) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
  // a Multitrack track was removed: its cables go, the ones after it move up a number
  document.addEventListener("pb-rename", (e) => {
    const map = e.detail, mv = (n) => (n in map ? map[n] : n);
    cables = cables.map(([f, t]) => [mv(f), mv(t)]).filter(([f, t]) => f && t);
    patchSel.value = "custom"; apply();
  });
  document.addEventListener("pb-redraw", () => draw());
  let opened = false;
  function openInstruments() {
    if (opened) return; opened = true;
    document.querySelectorAll("[data-roomverb]").forEach((r) => r.dispatchEvent(new Event("ac-open")));
  }
  document.addEventListener("pointerdown", () => { AudioCore.wake(); openInstruments(); }, { once: true });
  AudioCore.onChange(draw);
  window.addEventListener("resize", () => { if (narrow()) tidy(); else fit(); });

  // ---------- patches ----------
  const BUILT = {
    "Sequenced Resynth": { cables: [["Multitrack", "Output"], ["Resynth", "Roomverb"], ["Roomverb", "Output"], ["Wind Generator", "Output"], ["AV Color", "Output"]], midi: [["Sequencer", "Resynth"]] },
    "AV Color plays Resynth": { cables: [["Multitrack", "Output"], ["Resynth", "Delay"], ["Delay", "Roomverb"], ["Roomverb", "Output"]], midi: [["AV Color", "Resynth"]], knobs: { Delay: { "delay-time": 55, "delay-fb": 35, "delay-mix": 30 } } },
    "Sequencer jumps AV Color": { cables: [["Multitrack", "Output"], ["AV Color", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Output"]], midi: [["Sequencer", "AV Color"], ["Sequencer", "Resynth"]] },
    "Storm outside": { cables: [["Multitrack", "Output"], ["Wind Generator", "Filter"], ["Filter", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Output"]], midi: [["Sequencer", "Resynth"]], knobs: { Filter: { "filter-cut": 45, "filter-res": 30 } } },
    "Straight out": { cables: [["Multitrack", "Output"], ["Resynth", "Output"], ["Wind Generator", "Output"], ["Roomverb", "Output"], ["AV Color", "Output"]], midi: [] },
    "Record everything": { cables: [["Multitrack", "Output"], ["Resynth", "Delay"], ["Delay", "Roomverb"], ["Wind Generator", "Roomverb"], ["AV Color", "Roomverb"], ["Roomverb", "Output"], ["Roomverb", "Multitrack"]], midi: [["Sequencer", "Resynth"]] },
  };
  const patchSel = $("[data-pb-patch]");
  let mine = [];
  try { mine = JSON.parse(localStorage.getItem("patchbay-patches") || "[]"); } catch {}
  function fill(value) {
    const og = (label, opts) => { const g = document.createElement("optgroup"); g.label = label; g.append(...opts); return g; };
    patchSel.replaceChildren(
      og("Patches", Object.keys(BUILT).map((n) => new Option(n, "b:" + n))),
      ...(mine.length ? [og("Yours", mine.map((p) => new Option(p.name, "u:" + p.name)))] : []),
      og("\u2014", [new Option("Custom", "custom"), new Option("Save patch\u2026", "save"), ...(value && value.startsWith("u:") ? [new Option(`Delete ${value.slice(2)}`, "delete")] : [])]),
    );
    patchSel.value = value; patchSel.dataset.current = value;
  }
  const rename = (n) => (n === "Recorder" ? "Multitrack" : n); // patches saved before the Recorder became the Multitrack
  const winOf = (n) => { const j = space.querySelector(`[data-pb-out="${CSS.escape(n)}"], [data-pb-in="${CSS.escape(n)}"], [data-pb-mout="${CSS.escape(n)}"], [data-pb-min="${CSS.escape(n)}"]`); return j && j.closest("[data-pb-win]"); };
  // a patch can bring back closed windows and make the extra instances it uses
  function ensure(n) {
    const w = winOf(n);
    if (w) { if (w.hidden) show(w.dataset.pbWin); return true; }
    const m = n.match(/^(.+?) (\d+)$/);
    if (m && MULTI.has(m[1])) { instantiate(m[1], n); placeNew(n); fillAdd(); return true; }
    return false;
  }
  function setVal(inst, k, v) {
    if (k === "ftype") { const f = filters[inst]; if (f) { f.sel.value = v; f.biq.type = v; val[inst].ftype = v; } }
    else if (knobs[inst] && knobs[inst][k]) knobs[inst][k].set(v);
  }
  function load(p, reveal = true) {
    const fix = (list) => (list || []).map(([f, t]) => [rename(f), rename(t)]).filter(([f, t]) => (reveal ? ensure(f) && ensure(t) : (winOf(f) && !winOf(f).hidden) && (winOf(t) && !winOf(t).hidden)));
    cables = fix(p.cables); midi = fix(p.midi);
    for (const [k, v] of Object.entries(p.knobs || {})) {
      if (v && typeof v === "object") for (const [kk, vv] of Object.entries(v)) setVal(k, kk, vv);
      else setVal(k.startsWith("delay") ? "Delay" : k.startsWith("filter") ? "Filter" : "Output", k, v);
    }
    if (p.ftype) setVal("Filter", "ftype", p.ftype);
    apply();
  }
  patchSel.addEventListener("change", () => {
    const v = patchSel.value, cur = patchSel.dataset.current;
    if (v.startsWith("b:") || v.startsWith("u:")) remember();
    if (v.startsWith("b:")) { fill(v); load(BUILT[v.slice(2)]); return; }
    if (v.startsWith("u:")) { const p = mine.find((x) => x.name === v.slice(2)); fill(v); if (p && p.v === 2) loadSession(p.name); else if (p) load(p); return; }
    if (v === "custom") return;
    patchSel.value = cur;
    if (v === "save") {
      const name = (prompt("Patch name", cur && cur.startsWith("u:") ? cur.slice(2) : "") || "").trim();
      if (!name) return;
      const p = { name, v: 2 };
      const at = mine.findIndex((x) => x.name === name);
      if (at >= 0) mine[at] = p; else mine.push(p);
      localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("u:" + name);
      saveSession(name);
    } else if (v === "delete" && cur.startsWith("u:")) {
      if (!confirm(`Delete the patch "${cur.slice(2)}"?`)) return;
      sDel(cur.slice(2));
      mine = mine.filter((x) => x.name !== cur.slice(2)); localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("b:Sequenced Resynth");
    }
  });

  // ---------- output meter: stereo LEDs, green, yellow, red at the top ----------
  const mc = $("[data-pb-meter]"), mg = mc.getContext("2d"), td = new Float32Array(1024), lvs = [0, 0];
  (function meter() {
    requestAnimationFrame(meter);
    const W = (mc.width = mc.clientWidth * 2), H = (mc.height = mc.clientHeight * 2), segs = 24, pad = 3, gap = 3, cw = (W - pad * 2 - gap) / 2, sh = (H - pad * 2) / segs;
    mg.clearRect(0, 0, W, H);
    for (let ch = 0; ch < 2; ch++) {
      meterLR[ch].getFloatTimeDomainData(td);
      let pk = 0; for (const v of td) pk = Math.max(pk, Math.abs(v));
      const x = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 48) / 48));
      lvs[ch] = x > lvs[ch] ? x : lvs[ch] * 0.92 + x * 0.08;
      for (let k = 0; k < segs; k++) {
        const on = (k + 1) / segs <= lvs[ch] + 0.001, col = k >= segs - 3 ? "255,59,47" : k >= segs - 7 ? "255,206,56" : "52,208,88";
        mg.fillStyle = on ? `rgb(${col})` : `rgba(${col},0.12)`;
        mg.fillRect(pad + ch * (cw + gap), H - pad - (k + 1) * sh + 1, cw, sh - 2);
      }
    }
  })();

  // ---------- unplugging: double-click a cable ----------
  // which cable is under the pointer, by distance to the line as drawn (the cable layer itself takes no clicks)
  function cableNear(x, y, within = 7) {
    let best = null, bd = within;
    for (const [kind, list] of [["audio", cables], ["midi", midi]]) for (const [f, t] of list) {
      const k = `${kind}|${f}|${t}`, rope = ropes.get(k), pts = prefs.cables === "rope" ? rope && rope.on && rope.p : routes[k];
      if (!pts || pts.length < 4) continue;
      for (let i = 1; i < pts.length - 2; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
        const d = Math.hypot(x - (ax + u * dx), y - (ay + u * dy));
        if (d < bd) { bd = d; best = k; }
      }
    }
    return best;
  }
  let lastHit = { k: "", t: 0 };
  space.addEventListener("pointermove", (e) => {
    if (e.buttons || learning) return;
    const r = space.getBoundingClientRect(), k = cableNear(e.clientX - r.left, e.clientY - r.top);
    space.classList.toggle("is-on-cable", !!k);
  }, { passive: true });
  space.addEventListener("pointerdown", (e) => {
    if (learning || e.target.closest(".pb__jack, .pb__menu, .pb__win-head")) return;
    const r = space.getBoundingClientRect(), k = cableNear(e.clientX - r.left, e.clientY - r.top); if (!k) { lastHit = { k: "", t: 0 }; return; }
    const now = performance.now();
    if (lastHit.k === k && now - lastHit.t < 450) {
      const [kind, from, to] = k.split("|"), list = kind === "midi" ? midi : cables, i = list.findIndex(([f, t]) => f === from && t === to);
      if (i >= 0) { remember(); list.splice(i, 1); patchSel.value = "custom"; apply(); }
      lastHit = { k: "", t: 0 };
    } else lastHit = { k, t: now };
  });

  // ---------- map of the workspace ----------
  var mapEl = document.createElement("canvas"), mapQ = false, mapScale = 1;
  mapEl.className = "pb__map"; mapEl.hidden = true; mapEl.setAttribute("aria-hidden", "true"); document.body.append(mapEl);
  const mg2 = mapEl.getContext("2d");
  function drawMap() { if (!mapEl || mapQ) return; mapQ = true; requestAnimationFrame(() => { mapQ = false; paintMap(); }); }
  function paintMap() {
    const r = space.getBoundingClientRect(), W = space.clientWidth, H = space.clientHeight, onScreen = r.bottom > 120 && r.top < innerHeight - 120;
    // Auto: only when the workspace is a good deal taller than the window
    const showIt = onScreen && !narrow() && (prefs.map === "always" || (prefs.map === "auto" && H > innerHeight * 1.4));
    mapEl.hidden = !showIt; if (!showIt) return;
    let s = 150 / W; if (H * s > 240) s = 240 / H; mapScale = s;
    const mw = Math.round(W * s), mh = Math.round(H * s), dpr = Math.min(2, devicePixelRatio || 1);
    if (mapEl.width !== mw * dpr || mapEl.height !== mh * dpr) { mapEl.width = mw * dpr; mapEl.height = mh * dpr; mapEl.style.width = mw + "px"; mapEl.style.height = mh + "px"; }
    mg2.setTransform(dpr, 0, 0, dpr, 0, 0); mg2.clearRect(0, 0, mw, mh);
    mg2.fillStyle = "rgba(10,10,14,0.88)"; mg2.fillRect(0, 0, mw, mh);
    for (const n of shown()) { const w = wins[n]; mg2.fillStyle = /Multitrack|Cassette/.test(w.dataset.pbType) ? "#b9a780" : n === hot ? "#55555f" : "#34343c"; mg2.fillRect(w.offsetLeft * s, w.offsetTop * s, Math.max(2, w.offsetWidth * s), Math.max(2, w.offsetHeight * s)); }
    mg2.lineWidth = 1;
    let ci = 0;
    for (const [kind, list] of [["audio", cables], ["midi", midi]]) for (const [f, t] of list) {
      const k = `${kind}|${f}|${t}`, rope = ropes.get(k), pts = prefs.cables === "rope" ? rope && rope.p : routes[k];
      const col = kind === "midi" ? MIDI_COLOR : COLORS[ci++ % COLORS.length];
      if (!pts) continue;
      mg2.strokeStyle = col; mg2.beginPath(); pts.forEach(([x, y], j) => (j ? mg2.lineTo(x * s, y * s) : mg2.moveTo(x * s, y * s))); mg2.stroke();
    }
    const vy = Math.max(1, -r.top * s), vb = Math.min(mh - 1, (-r.top + innerHeight) * s);
    mg2.strokeStyle = "#efe6cd"; mg2.lineWidth = 1.5; mg2.strokeRect(1, vy, mw - 2, Math.max(4, vb - vy));
  }
  const mapGo = (e) => { const rr = mapEl.getBoundingClientRect(), y = (e.clientY - rr.top) / mapScale, r = space.getBoundingClientRect(); window.scrollTo({ top: scrollY + r.top + y - innerHeight / 2 }); };
  let mapDrag = false;
  mapEl.addEventListener("pointerdown", (e) => { mapDrag = true; mapEl.setPointerCapture(e.pointerId); mapGo(e); });
  mapEl.addEventListener("pointermove", (e) => { if (mapDrag) mapGo(e); });
  ["pointerup", "pointercancel"].forEach((t) => mapEl.addEventListener(t, () => { mapDrag = false; }));
  window.addEventListener("scroll", drawMap, { passive: true });
  window.addEventListener("resize", drawMap);

  // ---------- MIDI learn: any knob, fader, button or menu, from any controller ----------
  const MKEY = "patchbay-midimap", CTL = "[data-ac-knob], [data-knob], [role=slider], button, select, input[type=range]";
  let maps = {};
  try { maps = JSON.parse(localStorage.getItem(MKEY) || "{}"); } catch {}
  const saveMaps = () => localStorage.setItem(MKEY, JSON.stringify(maps));
  const ctlAt = (t) => { const el = t && t.closest && t.closest(CTL); return el && space.contains(el) && !el.closest(".pb__jack, .pb__win-head, .pb__menu") ? el : null; };
  const labelOf = (el) => { const inp = el.matches("[data-ac-knob], [data-knob]") ? el.querySelector("input") : el; return (inp && inp.getAttribute("aria-label")) || el.getAttribute("aria-label") || el.title || el.textContent.trim().slice(0, 40); };
  const ctlId = (el) => { const w = el.closest("[data-pb-win]"); return `${w ? w.dataset.pbWin : ""}|${labelOf(el)}`; };
  let ctlMap = null;
  const findCtl = (id) => {
    let el = ctlMap && ctlMap.get(id);
    if (!el || !el.isConnected) { ctlMap = new Map(); space.querySelectorAll(CTL).forEach((c) => { if (ctlAt(c)) { const k = ctlId(c); if (!ctlMap.has(k)) ctlMap.set(k, c); } }); el = ctlMap.get(id); }
    return el;
  };
  const lastV = {};
  function drive(el, id, v) {
    if (el.matches("[data-ac-knob], [data-knob], input[type=range]")) {
      const inp = el.tagName === "INPUT" ? el : el.querySelector("input"), lo = +inp.min || 0, hi = inp.max === "" ? 100 : +inp.max, st = +inp.step || 1, nv = Math.round((lo + v * (hi - lo)) / st) * st;
      if (+inp.value !== nv) { inp.value = nv; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })); }
    } else if (el.matches("[role=slider]")) el.dispatchEvent(new CustomEvent("ac-set", { detail: v }));
    else if (el.tagName === "SELECT") { const i = Math.min(el.options.length - 1, Math.floor(v * el.options.length)); if (el.selectedIndex !== i) { el.selectedIndex = i; el.dispatchEvent(new Event("change", { bubbles: true })); } }
    else if (v >= 0.5 && (lastV[id] || 0) < 0.5) el.click();
    lastV[id] = v;
  }
  let learning = false, target = null, listening = null;
  const heard = new Set();
  function listenCtl() {
    return (listening = listening || midiAccess().then((acc) => {
      if (!acc) { listening = null; return; }
      const attach = () => { for (const inp of acc.inputs.values()) if (!heard.has(inp)) { heard.add(inp); inp.addEventListener("midimessage", onCtl); } };
      attach(); acc.addEventListener("statechange", attach);
    }));
  }
  function onCtl(e) {
    if (prefs.midiIn && e.target.id !== prefs.midiIn) return;
    const [st, d1, d2] = e.data, cmd = st & 0xf0, ch = st & 15;
    let t, v;
    if (cmd === 0xb0) { t = "cc"; v = d2 / 127; } else if (cmd === 0x90 && d2 > 0) { t = "note"; v = 1; } else if (cmd === 0x80 || cmd === 0x90) { t = "note"; v = 0; } else return;
    if (learning && target) {
      if (t === "note" && !v) return;
      for (const k of Object.keys(maps)) if (maps[k].t === t && maps[k].ch === ch && maps[k].n === d1) delete maps[k];
      maps[ctlId(target)] = { t, ch, n: d1 }; saveMaps();
      target.classList.remove("is-learn-target"); target = null; markMaps();
      return;
    }
    for (const [id, m] of Object.entries(maps)) if (m.t === t && m.ch === ch && m.n === d1) { const el = findCtl(id); if (el) drive(el, id, v); }
  }
  function markMaps() {
    space.querySelectorAll("[data-cc]").forEach((el) => el.removeAttribute("data-cc"));
    for (const [id, m] of Object.entries(maps)) { const el = findCtl(id); if (el) el.dataset.cc = m.t === "cc" ? `CC${m.n}` : `N${m.n}`; }
  }
  const learnBtn = $("[data-pb-learn]");
  function setLearn(on) {
    learning = on; learnBtn.setAttribute("aria-pressed", String(on)); space.classList.toggle("is-learning", on);
    if (target) { target.classList.remove("is-learn-target"); target = null; }
    if (on) { listenCtl(); markMaps(); }
  }
  learnBtn.addEventListener("click", () => setLearn(!learning));
  // while learning, a click picks the control instead of using it; right-click forgets its mapping
  space.addEventListener("pointerdown", (e) => {
    if (!learning) return;
    const el = ctlAt(e.target); if (!el) return;
    e.preventDefault(); e.stopPropagation();
    if (target) target.classList.remove("is-learn-target");
    target = el; el.classList.add("is-learn-target");
  }, true);
  space.addEventListener("click", (e) => { if (learning && ctlAt(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);
  space.addEventListener("contextmenu", (e) => { if (!learning) return; const el = ctlAt(e.target); if (!el) return; e.preventDefault(); delete maps[ctlId(el)]; el.removeAttribute("data-cc"); saveMaps(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && learning) setLearn(false); });

  // ---------- settings ----------
  const baseNames = new Set();
  const gear = $("[data-pb-settings]"), panel = document.createElement("div");
  panel.className = "pb__set"; panel.hidden = true; bar.append(panel);
  const seg = (k, opts) => `<div class="pb__seg" data-set="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join("")}</div>`;
  panel.innerHTML = `
    <div class="pb__set-row"><span>Cables</span>${seg("cables", [["rope", "Rope"], ["grid", "Grid"]])}</div>
    <div class="pb__set-row"><span>Slack</span><input type="range" min="0" max="100" data-set="slack" aria-label="Cable slack"></div>
    <div class="pb__set-row"><span>Show cables</span>${seg("show", [["always", "Always"], ["hover", "On hover"]])}</div>
    <div class="pb__set-row"><span>Map</span>${seg("map", [["auto", "Auto"], ["always", "On"], ["off", "Off"]])}</div>
    <div class="pb__set-row"><span>Spacing</span>${seg("spacing", [["compact", "Compact"], ["roomy", "Roomy"]])}</div>
    <div class="pb__set-row"><span>Snap windows</span>${seg("snap", [["on", "On"], ["off", "Off"]])}</div>
    <div class="pb__set-row"><span>MIDI controller</span><select class="rv__select" data-set="midiIn" aria-label="MIDI controller"><option value="">All inputs</option></select></div>
    <div class="pb__set-row pb__set-acts"><button type="button" class="rv__btn" data-act="clearmidi">Clear MIDI maps</button><button type="button" class="rv__btn" data-act="reset">Reset layout</button></div>`;
  const prefVal = (k) => (k === "snap" ? (prefs.snap ? "on" : "off") : String(prefs[k]));
  const slackIn = panel.querySelector("[data-set=slack]"), midiSel = panel.querySelector("[data-set=midiIn]");
  if (prefs.midiIn) { midiSel.append(new Option("Saved device", prefs.midiIn)); midiSel.value = prefs.midiIn; }
  function syncPanel() {
    panel.querySelectorAll(".pb__seg").forEach((sg) => sg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === prefVal(sg.dataset.set)))));
    slackIn.value = prefs.slack; slackIn.disabled = prefs.cables !== "rope";
  }
  function prefChanged(k) {
    if (k === "cables") { ropes.clear(); simOn = false; draw(); }
    else if (k === "show") draw();
    else if (k === "map") drawMap();
    else if (k === "spacing") { GAP = prefs.spacing === "compact" ? 14 : 22; tidy(); }
  }
  panel.addEventListener("click", (e) => {
    const b = e.target.closest(".pb__seg button");
    if (b) { const k = b.parentElement.dataset.set; prefs[k] = k === "snap" ? b.dataset.v === "on" : b.dataset.v; savePrefs(); syncPanel(); prefChanged(k); return; }
    const a = e.target.closest("[data-act]"); if (!a) return;
    if (a.dataset.act === "reset") resetLayout();
    else if (a.dataset.act === "clearmidi") { maps = {}; saveMaps(); markMaps(); }
  });
  slackIn.addEventListener("input", () => { prefs.slack = +slackIn.value; savePrefs(); wake(); });
  midiSel.addEventListener("pointerdown", async () => {
    const acc = await midiAccess(); if (!acc) return;
    const keep = prefs.midiIn;
    midiSel.replaceChildren(new Option("All inputs", ""), ...[...acc.inputs.values()].map((d) => new Option(d.name, d.id)));
    midiSel.value = keep;
  });
  midiSel.addEventListener("change", () => { prefs.midiIn = midiSel.value; savePrefs(); listenCtl(); });
  gear.addEventListener("click", () => { panel.hidden = !panel.hidden; gear.setAttribute("aria-pressed", String(!panel.hidden)); if (!panel.hidden) syncPanel(); });
  document.addEventListener("pointerdown", (e) => { if (!panel.hidden && !e.target.closest(".pb__set, [data-pb-settings]")) { panel.hidden = true; gear.setAttribute("aria-pressed", "false"); } });
  // Reset layout: the starting windows, open and unfolded, packed; added ones put away
  function resetLayout() {
    remember();
    for (const n of Object.keys(wins)) {
      if (!baseNames.has(n)) { if (!wins[n].hidden) closeWin(n); continue; }
      wins[n].hidden = false; wins[n].classList.remove("is-folded"); wins[n].querySelector("[data-pb-fold]").setAttribute("aria-pressed", "false");
    }
    layout.wins = {};
    for (const n of Object.keys(wins)) { st(n).type = wins[n].dataset.pbType; if (!baseNames.has(n)) st(n).hidden = true; }
    tidy(); fillAdd();
  }

  // ---------- saved patches keep everything: windows, cables, every control, the tapes ----------
  function sdb() { return new Promise((res, rej) => { const q = indexedDB.open("patchy-sessions", 1); q.onupgradeneeded = () => q.result.createObjectStore("s"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
  async function sPut(k, v) { const db = await sdb(); await new Promise((res, rej) => { const tx = db.transaction("s", "readwrite"); tx.objectStore("s").put(v, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
  async function sGet(k) { const db = await sdb(); return new Promise((res) => { const q = db.transaction("s").objectStore("s").get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); }
  async function sDel(k) { try { const db = await sdb(); db.transaction("s", "readwrite").objectStore("s").delete(k); } catch {} }
  // controls by window and name; names used twice in one window are left alone
  function controlEls() {
    const m = new Map(), dup = new Set();
    space.querySelectorAll("input[type=range], select").forEach((el) => {
      const w = el.closest("[data-pb-win]"), label = el.getAttribute("aria-label"); if (!w || !label) return;
      const id = `${w.dataset.pbWin}|${label}`; if (m.has(id)) dup.add(id); m.set(id, el);
    });
    dup.forEach((id) => m.delete(id));
    return m;
  }
  async function saveSession(name) {
    const controls = {};
    for (const [id, el] of controlEls()) if (!el.closest(".pb__win[hidden]")) controls[id] = el.value;
    const data = { cables: cables.map((c) => c.slice()), midi: midi.map((c) => c.slice()), layout: JSON.parse(JSON.stringify(layout.wins)), controls, tapes: {} };
    for (const [n, t] of Object.entries(AudioCore.tapes || {})) if (wins[n] && !wins[n].hidden) data.tapes[n] = t.get();
    try { await sPut(name, data); } catch { alert("This patch could not be saved in this browser."); }
  }
  async function loadSession(name) {
    const data = await sGet(name); if (!data) return;
    for (const [n, s] of Object.entries(data.layout || {})) if (!wins[n] && s.type && MULTI.has(s.type)) instantiate(s.type, n);
    layout.wins = data.layout || {};
    for (const n of Object.keys(wins)) st(n).type = wins[n].dataset.pbType;
    restoreLayout(); fillAdd();
    for (const [n, t] of Object.entries(data.tapes || {})) if (AudioCore.tapes && AudioCore.tapes[n]) AudioCore.tapes[n].set(t);
    const els = controlEls();
    for (const [id, v] of Object.entries(data.controls || {})) { const el = els.get(id); if (!el || el.value === v) continue; el.value = v; el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); }
    load({ cables: data.cables, midi: data.midi }, true);
    saveLayout();
  }

  // ---------- undo for the patcher ----------
  const past = [], future = [], undoBtn = $("[data-pb-undo]");
  let booting = true, restoring = false, lastZone = "page";
  const snapP = () => JSON.stringify({ cables, midi, wins: layout.wins });
  function remember() {
    if (booting || restoring) return;
    const s = snapP(); if (past[past.length - 1] === s) return;
    past.push(s); if (past.length > 60) past.shift(); future.length = 0; undoBtn.disabled = false;
  }
  function restoreP(json) {
    restoring = true;
    const s = JSON.parse(json);
    for (const n of Object.keys(wins)) {
      // windows made after that point are put away again
      const ws = s.wins[n] || { type: wins[n].dataset.pbType, hidden: !baseNames.has(n) }, w = wins[n];
      w.hidden = !!ws.hidden; w.classList.toggle("is-folded", !!ws.fold); w.querySelector("[data-pb-fold]").setAttribute("aria-pressed", String(!!ws.fold));
      if (ws.x != null && !narrow()) { sizeWin(n, space.clientWidth); w.style.left = ws.x + "px"; w.style.top = ws.y + "px"; }
      s.wins[n] = ws;
    }
    layout.wins = s.wins; cables = s.cables; midi = s.midi;
    if (menuJack) closeMenu();
    patchSel.value = "custom"; apply(); fit(); saveLayout(); fillAdd();
    restoring = false;
  }
  function undoP() { if (!past.length) return; future.push(snapP()); restoreP(past.pop()); undoBtn.disabled = !past.length; }
  function redoP() { if (!future.length) return; past.push(snapP()); restoreP(future.pop()); undoBtn.disabled = false; }
  undoBtn.disabled = true;
  undoBtn.addEventListener("click", undoP);
  document.addEventListener("pointerdown", (e) => { lastZone = e.target.closest(".pb__win-body") ? "module" : e.target.closest("[data-pb-space], [data-patchbay]") ? "patcher" : "page"; }, true);
  document.addEventListener("keydown", (e) => {
    if (lastZone !== "patcher" || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range") return;
    e.preventDefault(); if (e.shiftKey) redoP(); else undoP();
  });

  // ---------- start ----------
  $$(".pb__space > [data-pb-win]").forEach((w) => { baseNames.add(w.dataset.pbWin); setupWindow(w.dataset.pbWin, w); });
  if (Object.keys(maps).length && navigator.permissions) navigator.permissions.query({ name: "midi" }).then((q) => { if (q.state === "granted") listenCtl(); }).catch(() => {});
  // instances made on earlier visits
  for (const [n, s] of Object.entries(layout.wins)) if (!wins[n] && s.type && MULTI.has(s.type)) instantiate(s.type, n);
  fillAdd();
  let cur = null;
  try { cur = JSON.parse(localStorage.getItem(CKEY) || "null"); } catch {}
  // lay out once the panels inside have their sizes, then put back the patch as it was left
  requestAnimationFrame(() => requestAnimationFrame(() => {
    restoreLayout();
    const sel = cur && cur.sel && (cur.sel === "custom" || cur.sel.startsWith("b:") && BUILT[cur.sel.slice(2)] || cur.sel.startsWith("u:")) ? cur.sel : "b:Sequenced Resynth";
    fill(sel);
    load(cur && Array.isArray(cur.cables) ? cur : BUILT["Sequenced Resynth"], false);
    fillAdd();
    booting = false;
  }));
});
