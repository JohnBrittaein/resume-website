// Patchy Lab on /lab/patch-bay/: every module is a window in a workspace with its jacks in its title bar
// (a Multitrack has a pair on each track). Audio cables run between audio jacks and MIDI cables between
// MIDI jacks; AudioCore does the routing. Click a jack for a list of everything it can connect to, or drag
// from it. Cables are ropes: a chain of points with a little slack and stiffness that windows push aside,
// so they drape around the modules and move live when a window is dragged. A path search on a grid
// picks which way round the windows a new cable starts and how long each cable should be. Windows move, fold and close; + Module adds another of most modules (each module type has an
// init(root, name) and a template on the page). Layout, instances and the current patch stay in this browser.
document.querySelectorAll("[data-patchbay]").forEach((bar) => {
  const space = document.querySelector("[data-pb-space]"), under = space.querySelector("[data-pb-cables]"), over = space.querySelector("[data-pb-cables-top]");
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const ctx = AudioCore.ctx();
  const lerpExp = (a, b, x) => a * Math.pow(b / a, x);
  const GAP = 22, LKEY = "patchbay-layout-3", CKEY = "patchbay-current";
  // the order windows are packed in, roughly the way signal flows
  const ORDER = ["Sequencer", "AV Color", "MIDI In", "MIDI Out", "Resynth", "Wind Generator", "Delay", "Filter", "Multitrack", "Cassette", "Output", "Roomverb"];
  const WIDTH = { Sequencer: 500, "AV Color": 430, "MIDI In": 300, "MIDI Out": 300, Output: 300, Resynth: "full", "Wind Generator": 600, Delay: 330, Filter: 330, Roomverb: "full", Multitrack: "auto", Cassette: "auto" };
  const MULTI = new Set(["Sequencer", "Resynth", "Wind Generator", "Roomverb", "Delay", "Filter", "Multitrack", "Cassette"]);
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
  AudioCore.defineType("Delay", initDelay);
  AudioCore.defineType("Filter", initFilter);
  initDelay($("[data-pb-win='Delay']"), "Delay");
  initFilter($("[data-pb-win='Filter']"), "Filter");
  const meterA = ctx.createAnalyser(); meterA.fftSize = 1024; AudioCore.master().connect(meterA);
  bindKnobs($("[data-pb-win='Output']"), "Output", { "out-vol": (v) => { AudioCore.master().gain.setTargetAtTime(Math.pow(v / 100, 2) * 1.5, ctx.currentTime, 0.02); return `${v}%`; } });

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
      const move = (ev) => {
        const x = Math.max(0, Math.min(space.clientWidth - w.offsetWidth, Math.round((ox + ev.clientX - sx) / 10) * 10));
        const y = Math.max(0, Math.round((oy + ev.clientY - sy) / 10) * 10);
        put(name, x, y); fit();
      };
      const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); saveLayout(); };
      head.addEventListener("pointermove", move); head.addEventListener("pointerup", up);
    });
    const fold = w.querySelector("[data-pb-fold]"), close = w.querySelector("[data-pb-close]");
    fold.addEventListener("click", () => { const f = !w.classList.contains("is-folded"); w.classList.toggle("is-folded", f); fold.setAttribute("aria-pressed", String(f)); st(name).fold = f; saveLayout(); fit(); });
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
    if (init) init(type === "Delay" || type === "Filter" ? w : w.querySelector(ROOT_SEL), name);
    if (opened) w.querySelectorAll("[data-roomverb]").forEach((r) => r.dispatchEvent(new Event("ac-open")));
    return w;
  }
  function show(n) { wins[n].hidden = false; st(n).hidden = false; placeNew(n); fillAdd(); }
  function openType(type) {
    let n = Object.keys(wins).find((k) => wins[k].dataset.pbType === type && wins[k].hidden);
    if (n) show(n);
    else if (MULTI.has(type)) { n = freeName(type); instantiate(type, n); placeNew(n); fillAdd(); }
    if (n) wins[n].scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function closeWin(n) {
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
  // Cables off: only the hovered window's cables show
  const wiresBtn = $("[data-pb-wires]");
  wiresBtn.addEventListener("click", () => { layout.hideWires = !layout.hideWires; wiresBtn.setAttribute("aria-pressed", String(!layout.hideWires)); saveLayout(); draw(); });
  wiresBtn.setAttribute("aria-pressed", String(!layout.hideWires));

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
    if (sig !== routedFor && sig !== routePending) { routePending = sig; clearTimeout(routeT); routeT = setTimeout(() => { computeRoutes(); routedFor = sig; routeVer++; wake(); }, 140); }
    syncRopes(); if (full) wake();
    const add = (from, to, kind, color) => {
      const rope = ropes.get(`${kind}|${from}|${to}`); if (!rope || !rope.on) return;
      const lit = (hotJacks && (hotJacks.has(from) || hotJacks.has(to))) || from === menuName || to === menuName;
      if (layout.hideWires && !lit) return;
      const d = smooth(rope.p);
      (lit ? hi : lo).push(`<path class="pb__cable${kind === "midi" ? " pb__cable--midi" : ""}${lit ? " is-lit" : ""}" d="${d}" stroke="${color}"><title>${kind === "midi" ? "MIDI: " : ""}${from} to ${to}</title></path>`);
    };
    cables.forEach(([f, t], i) => add(f, t, "audio", COLORS[i % COLORS.length]));
    midi.forEach(([f, t]) => add(f, t, "midi", MIDI_COLOR));
    if (temp) hi.push(`<path class="pb__cable pb__cable--temp is-lit" d="${curve(temp.a, temp.b)}" stroke="${temp.kind === "midi" ? MIDI_COLOR : "#efe6cd"}"/>`);
    under.innerHTML = ""; over.innerHTML = lo.join("") + hi.join("");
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
        r = { kind, from, to, p: pts, o: pts.map((q) => q.slice()), rest: len * 1.06, n, seeded: !!routes[key] };
        ropes.set(key, r);
      }
      // made before its route was ready: take the route's shape once, as soon as it is
      if (!r.seeded && routes[key] && routes[key].length > 1) { const len = polyLen(routes[key]); r.p = resample(routes[key], Math.max(8, Math.min(90, Math.round(len / 16)))); r.o = r.p.map((q) => q.slice()); r.rest = len * 1.06; r.seeded = true; }
      r.on = true; r.pins = pn;
    }
    for (const k of [...ropes.keys()]) if (!keep.has(k)) ropes.delete(k);
  }
  let simOn = false, quiet = 0;
  function wake() { quiet = 0; if (!simOn) { simOn = true; requestAnimationFrame(tick); } }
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
      const want = Math.max((routes[`${r.kind}|${r.from}|${r.to}`] ? polyLen(routes[`${r.kind}|${r.from}|${r.to}`]) : r.rest) * 1.06, polyLen(pn) * 1.03);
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
        P[i][0] += vx; P[i][1] += vy + 0.05;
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
    list.push([from, to]); patchSel.value = "custom";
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
    if (i >= 0) { const from = list.splice(i, 1)[0][0]; patchSel.value = "custom"; apply(); return startCable(kind, from, null, e); }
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
    if (i >= 0) { list.splice(i, 1); patchSel.value = "custom"; } else connect(kind, from, to);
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
    if (v.startsWith("b:")) { fill(v); load(BUILT[v.slice(2)]); return; }
    if (v.startsWith("u:")) { const p = mine.find((x) => x.name === v.slice(2)); fill(v); if (p) load(p); return; }
    if (v === "custom") return;
    patchSel.value = cur;
    if (v === "save") {
      const name = (prompt("Patch name", cur && cur.startsWith("u:") ? cur.slice(2) : "") || "").trim();
      if (!name) return;
      const p = { name, cables: cables.map((c) => c.slice()), midi: midi.map((c) => c.slice()), knobs: JSON.parse(JSON.stringify(val)) };
      const at = mine.findIndex((x) => x.name === name);
      if (at >= 0) mine[at] = p; else mine.push(p);
      localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("u:" + name);
    } else if (v === "delete" && cur.startsWith("u:")) {
      if (!confirm(`Delete the patch "${cur.slice(2)}"?`)) return;
      mine = mine.filter((x) => x.name !== cur.slice(2)); localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("b:Sequenced Resynth");
    }
  });

  // ---------- output meter ----------
  const mc = $("[data-pb-meter]"), mg = mc.getContext("2d"), td = new Float32Array(1024);
  let lv = 0;
  (function meter() {
    requestAnimationFrame(meter);
    meterA.getFloatTimeDomainData(td);
    let pk = 0; for (const v of td) pk = Math.max(pk, Math.abs(v));
    const x = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 48) / 48));
    lv = x > lv ? x : lv * 0.92 + x * 0.08;
    const W = (mc.width = mc.clientWidth * 2), H = (mc.height = mc.clientHeight * 2);
    mg.fillStyle = "rgba(255,255,255,0.06)"; mg.fillRect(0, 0, W, H);
    const g = mg.createLinearGradient(0, H, 0, 0); g.addColorStop(0, "#2ecc71"); g.addColorStop(0.75, "#f1c40f"); g.addColorStop(0.95, "#ff4d4d");
    mg.fillStyle = g; mg.fillRect(0, H * (1 - lv), W, H * lv);
  })();

  // ---------- start ----------
  $$(".pb__space > [data-pb-win]").forEach((w) => setupWindow(w.dataset.pbWin, w));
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
  }));
});
