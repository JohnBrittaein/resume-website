// Patch bay on /lab/patch-bay/: the instruments below register their outputs (and inputs) with
// AudioCore; here they're wired together by cables, with a delay, a filter, a recorder and the
// output. Patches are saved in this browser.
document.querySelectorAll("[data-patchbay]").forEach((root) => {
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const rack = $("[data-pb-rack]"), svg = $("[data-pb-cables]");
  const ctx = AudioCore.ctx();
  const lerpExp = (a, b, x) => a * Math.pow(b / a, x);

  // ---------- utilities ----------
  // Delay: stereo ping-pong
  const dIn = ctx.createGain(), dOut = ctx.createGain(), dDry = ctx.createGain(), dWet = ctx.createGain();
  const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = "explicit";
  const dl = ctx.createDelay(2), dr = ctx.createDelay(2), fbL = ctx.createGain(), fbR = ctx.createGain(), merge = ctx.createChannelMerger(2);
  dIn.connect(dDry).connect(dOut);
  dIn.connect(mono).connect(dl);
  dl.connect(fbL).connect(dr); dr.connect(fbR).connect(dl);
  dl.connect(merge, 0, 0); dr.connect(merge, 0, 1); merge.connect(dWet).connect(dOut);
  // Filter
  const fIn = ctx.createGain(), biq = ctx.createBiquadFilter(), fOut = ctx.createGain();
  fIn.connect(biq).connect(fOut);
  // Recorder (takes whatever is patched in)
  const rIn = ctx.createGain(), rDest = ctx.createMediaStreamDestination();
  rIn.connect(rDest);
  AudioCore.register("Delay", { in: dIn, out: dOut });
  AudioCore.register("Filter", { in: fIn, out: fOut });
  AudioCore.register("Recorder", { in: rIn });
  // Output: the master, with a meter
  const meterA = ctx.createAnalyser(); meterA.fftSize = 1024; AudioCore.master().connect(meterA);

  const val = {};
  const knobs = {};
  const set = {
    "delay-time": (v) => { const t = lerpExp(0.03, 1.2, v / 100); dl.delayTime.setTargetAtTime(t, ctx.currentTime, 0.05); dr.delayTime.setTargetAtTime(t, ctx.currentTime, 0.05); return `${Math.round(t * 1000)} ms`; },
    "delay-fb": (v) => { const g = (v / 100) * 0.9; fbL.gain.value = g; fbR.gain.value = g; return `${v}%`; },
    "delay-mix": (v) => { const m = v / 100; dDry.gain.value = Math.cos((m * Math.PI) / 2); dWet.gain.value = Math.sin((m * Math.PI) / 2); return `${v}%`; },
    "filter-cut": (v) => { const f = lerpExp(40, 18000, v / 100); biq.frequency.setTargetAtTime(f, ctx.currentTime, 0.02); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} k`; },
    "filter-res": (v) => { biq.Q.value = lerpExp(0.5, 18, v / 100); return `${v}%`; },
    "out-vol": (v) => { AudioCore.master().gain.setTargetAtTime(Math.pow(v / 100, 2) * 1.5, ctx.currentTime, 0.02); return `${v}%`; },
  };
  $$("[data-pb-knob]").forEach((el) => {
    const name = el.dataset.pbKnob, out = root.querySelector(`[data-pb-val="${name}"]`);
    knobs[name] = AudioCore.knob(el, (v) => { val[name] = v; out.textContent = set[name](v); });
    val[name] = knobs[name].get(); out.textContent = set[name](val[name]);
  });
  const ftype = $("[data-pb-ftype]");
  ftype.addEventListener("change", () => { biq.type = ftype.value; });
  biq.type = ftype.value;

  // recorder
  const recBtn = $("[data-pb-rec]"), recTime = $("[data-pb-rec-time]"), recDl = $("[data-pb-rec-dl]");
  let rec = null, chunks = [], t0 = 0, timer = 0;
  recBtn.addEventListener("click", async () => {
    await AudioCore.wake();
    if (rec) { rec.stop(); return; }
    chunks = []; rec = new MediaRecorder(rDest.stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      clearInterval(timer);
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" }), ext = /ogg/.test(blob.type) ? "ogg" : /mp4/.test(blob.type) ? "m4a" : "webm";
      if (recDl.href) URL.revokeObjectURL(recDl.href);
      recDl.href = URL.createObjectURL(blob); recDl.download = `patch-bay.${ext}`; recDl.hidden = false;
      rec = null; recBtn.setAttribute("aria-pressed", "false"); recBtn.textContent = "Rec";
    };
    rec.start(); t0 = Date.now(); recBtn.setAttribute("aria-pressed", "true"); recBtn.textContent = "Stop";
    timer = setInterval(() => { recTime.textContent = `${((Date.now() - t0) / 1000).toFixed(1)} s`; }, 100);
  });

  // ---------- cables ----------
  const COLORS = ["#ffb070", "#8fd3ff", "#b8f07a", "#ff8fb8", "#d0a8ff", "#ffe27a"];
  let cables = [];
  const jackPos = (sel) => {
    const el = root.querySelector(sel); if (!el) return null;
    const r = el.getBoundingClientRect(), rr = rack.getBoundingClientRect();
    return [r.left - rr.left + r.width / 2, r.top - rr.top + r.height / 2];
  };
  const curve = ([x1, y1], [x2, y2]) => { const dx = Math.max(40, Math.abs(x2 - x1) * 0.5); return `M ${x1} ${y1} C ${x1 + dx} ${y1 + 30}, ${x2 - dx} ${y2 + 30}, ${x2} ${y2}`; };
  let temp = null;
  function draw() {
    const rr = rack.getBoundingClientRect();
    svg.setAttribute("viewBox", `0 0 ${rr.width} ${rr.height}`);
    const parts = cables.map(([from, to], i) => {
      const a = jackPos(`[data-pb-out="${from}"]`), b = jackPos(`[data-pb-in="${to}"]`);
      if (!a || !b) return "";
      const d = curve(a, b), c = COLORS[i % COLORS.length];
      return `<path class="pb__cable" d="${d}" stroke="${c}"/><path class="pb__cable-hit" d="${d}" data-i="${i}"><title>${from} to ${to}: click to remove</title></path>`;
    });
    if (temp) parts.push(`<path class="pb__cable pb__cable--temp" d="${curve(temp.a, temp.b)}" stroke="#efe6cd"/>`);
    svg.innerHTML = parts.join("");
    $$("[data-pb-out], [data-pb-in]").forEach((j) => {
      const n = j.dataset.pbOut || j.dataset.pbIn, used = cables.some(([f, t]) => (j.dataset.pbOut ? f === n : t === n));
      j.classList.toggle("is-used", used);
    });
    const live = AudioCore.modules();
    $$("[data-pb-live]").forEach((d) => d.classList.toggle("is-on", d.dataset.pbLive === "Output" || live.includes(d.dataset.pbLive)));
  }
  function apply() { AudioCore.setCables(cables); draw(); }
  svg.addEventListener("click", (e) => {
    const i = e.target.dataset && e.target.dataset.i;
    if (i === undefined) return;
    cables.splice(+i, 1); apply(); patchSel.value = "custom";
  });
  $$("[data-pb-out]").forEach((j) => j.addEventListener("pointerdown", (e) => {
    e.preventDefault(); AudioCore.wake(); openInstruments();
    const from = j.dataset.pbOut, a = jackPos(`[data-pb-out="${from}"]`);
    const rr = rack.getBoundingClientRect();
    temp = { from, a, b: [e.clientX - rr.left, e.clientY - rr.top] }; draw();
    const move = (ev) => { temp.b = [ev.clientX - rr.left, ev.clientY - rr.top]; draw(); };
    const up = (ev) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const target = document.elementFromPoint(ev.clientX, ev.clientY), inJack = target && target.closest("[data-pb-in]");
      temp = null;
      if (inJack) {
        const to = inJack.dataset.pbIn;
        if (to !== from && !cables.some(([f, t]) => f === from && t === to)) { cables.push([from, to]); patchSel.value = "custom"; }
      }
      apply();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }));
  // a cable into Roomverb needs Roomverb's audio running
  let opened = false;
  function openInstruments() {
    if (opened) return; opened = true;
    document.querySelectorAll("[data-roomverb]").forEach((r) => r.dispatchEvent(new Event("ac-open")));
  }
  document.addEventListener("pointerdown", () => { AudioCore.wake(); openInstruments(); }, { once: true });
  AudioCore.onChange(draw);
  new ResizeObserver(draw).observe(rack);
  window.addEventListener("resize", draw);

  // ---------- patches ----------
  const BUILT = {
    "Resynth in a room": { cables: [["Resynth", "Roomverb"], ["Roomverb", "Output"], ["Wind Generator", "Output"]] },
    "Straight out": { cables: [["Resynth", "Output"], ["Wind Generator", "Output"], ["Roomverb", "Output"]] },
    "Echoes in a hall": { cables: [["Resynth", "Delay"], ["Delay", "Roomverb"], ["Roomverb", "Output"], ["Wind Generator", "Output"]], knobs: { "delay-time": 55, "delay-fb": 45, "delay-mix": 40 } },
    "Storm outside": { cables: [["Wind Generator", "Filter"], ["Filter", "Roomverb"], ["Resynth", "Roomverb"], ["Roomverb", "Output"]], knobs: { "filter-cut": 45, "filter-res": 30 } },
    "Record everything": { cables: [["Resynth", "Delay"], ["Delay", "Roomverb"], ["Wind Generator", "Roomverb"], ["Roomverb", "Output"], ["Roomverb", "Recorder"]] },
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
    cables = p.cables.map((c) => c.slice());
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
      const p = { name, cables: cables.map((c) => c.slice()), knobs: { ...val }, ftype: ftype.value };
      const at = mine.findIndex((x) => x.name === name);
      if (at >= 0) mine[at] = p; else mine.push(p);
      localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("u:" + name);
    } else if (v === "delete" && cur.startsWith("u:")) {
      if (!confirm(`Delete the patch "${cur.slice(2)}"?`)) return;
      mine = mine.filter((x) => x.name !== cur.slice(2)); localStorage.setItem("patchbay-patches", JSON.stringify(mine)); fill("b:Resynth in a room");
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

  fill("b:Resynth in a room");
  load(BUILT["Resynth in a room"]);
});
