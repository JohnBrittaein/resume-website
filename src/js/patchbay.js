// Patch bay on /lab/patch-bay/: every module is a window in a workspace, with its jacks in its
// title bar. Audio cables run between audio jacks and MIDI cables between MIDI jacks; AudioCore
// does the routing. Windows can be dragged anywhere; the layout and patches are kept in this browser.
document.querySelectorAll("[data-patchbay]").forEach((bar) => {
  const space = document.querySelector("[data-pb-space]"), svg = space.querySelector("[data-pb-cables]");
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const ctx = AudioCore.ctx();
  const lerpExp = (a, b, x) => a * Math.pow(b / a, x);

  // ---------- utilities ----------
  const dIn = ctx.createGain(), dOut = ctx.createGain(), dDry = ctx.createGain(), dWet = ctx.createGain();
  const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = "explicit";
  const dl = ctx.createDelay(2), dr = ctx.createDelay(2), fbL = ctx.createGain(), fbR = ctx.createGain(), merge = ctx.createChannelMerger(2);
  dIn.connect(dDry).connect(dOut);
  dIn.connect(mono).connect(dl);
  dl.connect(fbL).connect(dr); dr.connect(fbR).connect(dl);
  dl.connect(merge, 0, 0); dr.connect(merge, 0, 1); merge.connect(dWet).connect(dOut);
  const fIn = ctx.createGain(), biq = ctx.createBiquadFilter(), fOut = ctx.createGain();
  fIn.connect(biq).connect(fOut);
  AudioCore.register("Delay", { in: dIn, out: dOut });
  AudioCore.register("Filter", { in: fIn, out: fOut });
  const meterA = ctx.createAnalyser(); meterA.fftSize = 1024; AudioCore.master().connect(meterA);
  const val = {}, knobs = {};
  const set = {
    "delay-time": (v) => { const t = lerpExp(0.03, 1.2, v / 100); dl.delayTime.setTargetAtTime(t, ctx.currentTime, 0.05); dr.delayTime.setTargetAtTime(t, ctx.currentTime, 0.05); return `${Math.round(t * 1000)} ms`; },
    "delay-fb": (v) => { const g = (v / 100) * 0.9; fbL.gain.value = g; fbR.gain.value = g; return `${v}%`; },
    "delay-mix": (v) => { const m = v / 100; dDry.gain.value = Math.cos((m * Math.PI) / 2); dWet.gain.value = Math.sin((m * Math.PI) / 2); return `${v}%`; },
    "filter-cut": (v) => { const f = lerpExp(40, 18000, v / 100); biq.frequency.setTargetAtTime(f, ctx.currentTime, 0.02); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} k`; },
    "filter-res": (v) => { biq.Q.value = lerpExp(0.5, 18, v / 100); return `${v}%`; },
    "out-vol": (v) => { AudioCore.master().gain.setTargetAtTime(Math.pow(v / 100, 2) * 1.5, ctx.currentTime, 0.02); return `${v}%`; },
  };
  $$("[data-pb-knob]").forEach((el) => {
    const name = el.dataset.pbKnob, out = document.querySelector(`[data-pb-val="${name}"]`);
    knobs[name] = AudioCore.knob(el, (v) => { val[name] = v; out.textContent = set[name](v); });
    val[name] = knobs[name].get(); out.textContent = set[name](val[name]);
  });
  const ftype = $("[data-pb-ftype]");
  ftype.addEventListener("change", () => { biq.type = ftype.value; });
  biq.type = ftype.value;
  // the Recorder is its own module (tape.js)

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
  const wins = Object.fromEntries($$("[data-pb-win]").map((w) => [w.dataset.pbWin, w]));
  const GAP = 14;
  let z = 10;
  // default arrangement: rows of windows; a column entry stacks windows in one slot
  const ROWS = [
    [["Sequencer", 500], ["AV Color", 430], [["MIDI In", "MIDI Out", "Output"], "rest"]],
    [["Resynth", "full"]],
    [["Wind Generator", 600], [["Delay", "Filter"], "rest"]],
    [["Recorder", "full"]],
    [["Roomverb", "full"]],
  ];
  function defaultLayout() {
    const W = space.clientWidth, pos = {};
    if (W < 900) { let y = 0; for (const n of Object.keys(wins)) { pos[n] = { x: 0, y, w: W }; wins[n].style.width = W + "px"; y += wins[n].offsetHeight + GAP; } return pos; }
    let y = 0;
    for (const row of ROWS) {
      const fixed = row.reduce((s, [, w]) => s + (typeof w === "number" ? w : 0), 0), rest = W - fixed - GAP * (row.length - 1);
      let x = 0, rowH = 0;
      for (const [names, w0] of row) {
        const w = w0 === "full" ? W : w0 === "rest" ? rest : w0, list = Array.isArray(names) ? names : [names];
        let yy = y;
        for (const n of list) { wins[n].style.width = w + "px"; pos[n] = { x, y: yy, w }; yy += wins[n].offsetHeight + GAP; }
        rowH = Math.max(rowH, yy - y - GAP); x += w + GAP;
      }
      y += rowH + GAP;
    }
    return pos;
  }
  let layout = null;
  try { layout = JSON.parse(localStorage.getItem("patchbay-layout-2") || "null"); } catch {}
  function place(pos) {
    let bottom = 0;
    for (const [n, p] of Object.entries(pos)) {
      const w = wins[n]; if (!w) continue;
      w.style.width = p.w + "px"; w.style.left = p.x + "px"; w.style.top = p.y + "px";
    }
    for (const w of Object.values(wins)) bottom = Math.max(bottom, w.offsetTop + w.offsetHeight);
    space.style.height = bottom + GAP + "px";
    draw();
  }
  function ensureLayout() {
    if (!layout || Object.keys(wins).some((n) => !layout[n]) || space.clientWidth < 900) layout = defaultLayout();
    place(layout);
  }
  $("[data-pb-reset]").addEventListener("click", () => { localStorage.removeItem("patchbay-layout-2"); layout = defaultLayout(); place(layout); });
  // drag a window by its title bar
  Object.entries(wins).forEach(([n, w]) => {
    const head = w.querySelector("[data-pb-drag]");
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".pb__jack") || space.clientWidth < 900) return;
      e.preventDefault(); head.setPointerCapture(e.pointerId);
      w.style.zIndex = ++z;
      const sx = e.clientX, sy = e.clientY, ox = w.offsetLeft, oy = w.offsetTop;
      const move = (ev) => {
        const x = Math.max(0, Math.min(space.clientWidth - w.offsetWidth, Math.round((ox + ev.clientX - sx) / 10) * 10));
        const y = Math.max(0, Math.round((oy + ev.clientY - sy) / 10) * 10);
        w.style.left = x + "px"; w.style.top = y + "px";
        layout[n] = { ...layout[n], x, y };
        let bottom = 0; for (const v of Object.values(wins)) bottom = Math.max(bottom, v.offsetTop + v.offsetHeight);
        space.style.height = bottom + GAP + "px";
        draw();
      };
      const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); localStorage.setItem("patchbay-layout-2", JSON.stringify(layout)); };
      head.addEventListener("pointermove", move); head.addEventListener("pointerup", up);
    });
    new ResizeObserver(() => { if (layout) { let bottom = 0; for (const v of Object.values(wins)) bottom = Math.max(bottom, v.offsetTop + v.offsetHeight); space.style.height = bottom + GAP + "px"; draw(); } }).observe(w);
  });

  // ---------- cables ----------
  const COLORS = ["#ffb070", "#8fd3ff", "#b8f07a", "#ff8fb8", "#ffe27a", "#9ff0e0"];
  const MIDI_COLOR = "#c792ff";
  let cables = [], midi = [];
  const jackPos = (sel) => {
    const el = document.querySelector(sel); if (!el) return null;
    const r = el.getBoundingClientRect(), rr = space.getBoundingClientRect();
    return [r.left - rr.left + r.width / 2, r.top - rr.top + r.height / 2];
  };
  // cables leave outputs to the right and enter inputs from the left, sagging a little; the bends stay inside the workspace
  const curve = ([x1, y1], [x2, y2]) => { const W = space.clientWidth, dx = Math.min(160, Math.max(50, Math.abs(x2 - x1) * 0.45)), sag = 40 + Math.abs(x2 - x1) * 0.06, c1 = Math.min(W - 4, x1 + dx), c2 = Math.max(4, x2 - dx); return `M ${x1} ${y1} C ${c1} ${y1 + sag}, ${c2} ${y2 + sag}, ${x2} ${y2}`; };
  let temp = null;
  function draw() {
    svg.setAttribute("viewBox", `0 0 ${space.clientWidth} ${space.clientHeight}`);
    const parts = [];
    cables.forEach(([from, to], i) => {
      const a = jackPos(`[data-pb-out="${from}"]`), b = jackPos(`[data-pb-in="${to}"]`); if (!a || !b) return;
      const d = curve(a, b);
      parts.push(`<path class="pb__cable" d="${d}" stroke="${COLORS[i % COLORS.length]}"/><path class="pb__cable-hit" d="${d}" data-kind="audio" data-i="${i}"><title>${from} to ${to}</title></path>`);
    });
    midi.forEach(([from, to], i) => {
      const a = jackPos(`[data-pb-mout="${from}"]`), b = jackPos(`[data-pb-min="${to}"]`); if (!a || !b) return;
      const d = curve(a, b);
      parts.push(`<path class="pb__cable pb__cable--midi" d="${d}" stroke="${MIDI_COLOR}"/><path class="pb__cable-hit" d="${d}" data-kind="midi" data-i="${i}"><title>MIDI: ${from} to ${to}</title></path>`);
    });
    if (temp) parts.push(`<path class="pb__cable pb__cable--temp" d="${curve(temp.a, temp.b)}" stroke="${temp.kind === "midi" ? MIDI_COLOR : "#efe6cd"}"/>`);
    svg.innerHTML = parts.join("");
    const used = (attr, list, idx) => (n) => list.some((c) => c[idx] === n);
    $$("[data-pb-out]").forEach((j) => j.classList.toggle("is-used", used("", cables, 0)(j.dataset.pbOut)));
    $$("[data-pb-in]").forEach((j) => j.classList.toggle("is-used", used("", cables, 1)(j.dataset.pbIn)));
    $$("[data-pb-mout]").forEach((j) => j.classList.toggle("is-used", used("", midi, 0)(j.dataset.pbMout)));
    $$("[data-pb-min]").forEach((j) => j.classList.toggle("is-used", used("", midi, 1)(j.dataset.pbMin)));
    const live = AudioCore.modules();
    $$("[data-pb-live]").forEach((d) => d.classList.toggle("is-on", d.dataset.pbLive === "Output" || live.includes(d.dataset.pbLive)));
  }
  function apply() { AudioCore.setCables(cables, midi); draw(); }
  // cables never block the controls under them: to unplug one, click (or drag out of) the input it goes into
  const startCable = (j, kind, fromName) => (e) => {
    e.preventDefault(); e.stopPropagation(); AudioCore.wake(); openInstruments();
    const from = fromName || (kind === "midi" ? j.dataset.pbMout : j.dataset.pbOut), rr = space.getBoundingClientRect();
    temp = { kind, a: jackPos(kind === "midi" ? `[data-pb-mout="${from}"]` : `[data-pb-out="${from}"]`), b: [e.clientX - rr.left, e.clientY - rr.top] }; draw();
    // near the top or bottom of the window the page scrolls, so a cable can reach a jack that is off screen
    let lastEv = e, scrolling = 0;
    const scrollTick = () => {
      const y = lastEv.clientY, edge = 70, v = y < edge ? -(edge - y) / 3 : y > innerHeight - edge ? (y - (innerHeight - edge)) / 3 : 0;
      if (v) { window.scrollBy(0, v); const r2 = space.getBoundingClientRect(); temp.b = [lastEv.clientX - r2.left, lastEv.clientY - r2.top]; draw(); }
      scrolling = requestAnimationFrame(scrollTick);
    };
    scrolling = requestAnimationFrame(scrollTick);
    const move = (ev) => { lastEv = ev; const r2 = space.getBoundingClientRect(); temp.b = [ev.clientX - r2.left, ev.clientY - r2.top]; draw(); };
    const up = (ev) => {
      cancelAnimationFrame(scrolling);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const tgt = document.elementFromPoint(ev.clientX, ev.clientY), jack = tgt && tgt.closest(kind === "midi" ? "[data-pb-min]" : "[data-pb-in]");
      temp = null;
      if (jack) {
        const to = kind === "midi" ? jack.dataset.pbMin : jack.dataset.pbIn, list = kind === "midi" ? midi : cables;
        if (to !== from && !list.some(([f, t]) => f === from && t === to)) { list.push([from, to]); patchSel.value = "custom"; }
      }
      apply();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  // pulling a cable out of an input: it follows the pointer; let go on another input to move it, anywhere else to unplug
  const pullCable = (j, kind) => (e) => {
    const to = kind === "midi" ? j.dataset.pbMin : j.dataset.pbIn, list = kind === "midi" ? midi : cables;
    let i = -1;
    for (let k = list.length - 1; k >= 0; k--) if (list[k][1] === to) { i = k; break; }
    if (i < 0) return;
    const from = list.splice(i, 1)[0][0];
    apply(); patchSel.value = "custom";
    startCable(null, kind, from)(e);
  };
  space.addEventListener("pointerdown", (e) => {
    const j = e.target.closest(".pb__jack"); if (!j) return;
    if (j.dataset.pbOut) startCable(j, "audio")(e);
    else if (j.dataset.pbMout) startCable(j, "midi")(e);
    else if (j.dataset.pbIn) pullCable(j, "audio")(e);
    else if (j.dataset.pbMin) pullCable(j, "midi")(e);
  });
  // a Recorder track was removed: its cables go, the ones after it move up a number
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
  window.addEventListener("resize", () => { if (space.clientWidth < 900 || !layout) layout = defaultLayout(); place(layout); });

  // ---------- patches ----------
  const BUILT = {
    "Sequenced Resynth": { cables: [["Recorder", "Output"], ["Resynth", "Roomverb"], ["Roomverb", "Output"], ["Wind Generator", "Output"], ["AV Color", "Output"]], midi: [["Sequencer", "Resynth"]] },
    "AV Color plays Resynth": { cables: [["Recorder", "Output"], ["Resynth", "Delay"], ["Delay", "Roomverb"], ["Roomverb", "Output"]], midi: [["AV Color", "Resynth"]], knobs: { "delay-time": 55, "delay-fb": 35, "delay-mix": 30 } },
    "Sequencer jumps AV Color": { cables: [["Recorder", "Output"], ["AV Color", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Output"]], midi: [["Sequencer", "AV Color"], ["Sequencer", "Resynth"]] },
    "Storm outside": { cables: [["Recorder", "Output"], ["Wind Generator", "Filter"], ["Filter", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Output"]], midi: [["Sequencer", "Resynth"]], knobs: { "filter-cut": 45, "filter-res": 30 } },
    "Straight out": { cables: [["Recorder", "Output"], ["Resynth", "Output"], ["Wind Generator", "Output"], ["Roomverb", "Output"], ["AV Color", "Output"]], midi: [] },
    "Record everything": { cables: [["Recorder", "Output"], ["Resynth", "Delay"], ["Delay", "Roomverb"], ["Wind Generator", "Roomverb"], ["AV Color", "Roomverb"], ["Roomverb", "Output"], ["Roomverb", "Recorder"]], midi: [["Sequencer", "Resynth"]] },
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
  function load(p) {
    cables = (p.cables || []).map((c) => c.slice()); midi = (p.midi || []).map((c) => c.slice());
    for (const [k, v] of Object.entries(p.knobs || {})) if (knobs[k]) knobs[k].set(v);
    if (p.ftype) { ftype.value = p.ftype; biq.type = p.ftype; }
    apply();
  }
  patchSel.addEventListener("change", () => {
    const v = patchSel.value, cur = patchSel.dataset.current;
    if (v.startsWith("b:")) { load(BUILT[v.slice(2)]); fill(v); return; }
    if (v.startsWith("u:")) { const p = mine.find((x) => x.name === v.slice(2)); if (p) load(p); fill(v); return; }
    if (v === "custom") return;
    patchSel.value = cur;
    if (v === "save") {
      const name = (prompt("Patch name", cur && cur.startsWith("u:") ? cur.slice(2) : "") || "").trim();
      if (!name) return;
      const p = { name, cables: cables.map((c) => c.slice()), midi: midi.map((c) => c.slice()), knobs: { ...val }, ftype: ftype.value };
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

  fill("b:Sequenced Resynth");
  load(BUILT["Sequenced Resynth"]);
  // lay out once the panels inside have their sizes
  requestAnimationFrame(() => requestAnimationFrame(ensureLayout));
});
