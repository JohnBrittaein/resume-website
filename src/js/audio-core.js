// Shared pieces for the browser instruments (Resynth, Wind Generator, Roomverb, the sequencer,
// the color studio, the patch bay's utilities): one AudioContext for the page, a knob that works
// on any range input, a routing layer and a shared transport.
//
// Each module registers under a name: { out, in } audio nodes and/or { midiIn(msg), midiOut: true }.
// Normally every audio output plays into the master and MIDI goes nowhere; on the patch bay page,
// cables decide where audio and MIDI go. MIDI messages are { type: "on", note, vel } and
// { type: "off", note }.
const AudioCore = (() => {
  let ctx = null, master = null, cables = null, midiCables = [];
  const mods = new Map(), listeners = new Set(), tListeners = new Set(), midiListeners = new Set(), taps = new Map(), bypassed = new Set();
  const notify = () => listeners.forEach((f) => f());
  // transport: tempo and play state shared by everything that steps in time
  const transport = { bpm: 110, playing: false, start: 0 };
  // performance settings (Patchy Lab's gear): visuals draw every frame, every 2nd or every 4th; Eco turns off
  // the oversampling on every waveshaper (saturation, tape, the master soft clip). Renders keep full quality.
  const perf = { every: 1, eco: false };
  try { const s = JSON.parse(localStorage.getItem("patchbay-settings") || "{}"); perf.every = { full: 1, light: 2, low: 4 }[s.visuals] || 1; perf.eco = s.quality === "eco"; } catch {}
  const shapers = [];
  const OS = Object.getOwnPropertyDescriptor(WaveShaperNode.prototype, "oversample");
  return {
    ctx() {
      if (!ctx) {
        // the sample rate is a setting (the device default, 48 kHz or 96 kHz); a browser that refuses gets its default
        // and so is the buffer: Lowest (the smallest the device allows), Balanced, or Safe (fewer dropouts on a busy machine)
        let rate = 0, hint = "interactive";
        try { const st = JSON.parse(localStorage.getItem("patchbay-settings") || "{}"); rate = +st.sampleRate || 0; hint = { balanced: "balanced", safe: "playback" }[st.latency] || "interactive"; } catch {}
        try { ctx = new AudioContext(rate ? { latencyHint: hint, sampleRate: rate } : { latencyHint: hint }); } catch { ctx = new AudioContext({ latencyHint: hint }); }
        // every waveshaper made on this context remembers the oversampling it asked for, so Eco can be switched live
        const make = ctx.createWaveShaper.bind(ctx);
        ctx.createWaveShaper = () => {
          const n = make(); let want = "none";
          Object.defineProperty(n, "oversample", { get: () => OS.get.call(n), set: (v) => { want = v; OS.set.call(n, perf.eco ? "none" : v); } });
          n._want = () => want; shapers.push(new WeakRef(n));
          return n;
        };
      }
      return ctx;
    },
    // the master: everything ends in a transparent limiter just under full scale, then a soft clip for
    // anything that slips past, so stacking modules never hits hard digital clipping
    master() {
      if (!master) {
        const c = this.ctx(); master = c.createGain();
        const lim = c.createDynamicsCompressor();
        lim.threshold.value = -1.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
        const clip = c.createWaveShaper(), n = 4096, curve = new Float32Array(n);
        for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 4, a = Math.abs(x); curve[i] = a < 0.9 ? x : Math.sign(x) * (0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1)); }
        const room = c.createGain(); room.gain.value = 1 / 4;
        clip.curve = curve; clip.oversample = "2x"; // a safety net that only bends what slips past the limiter: 2x is plenty, and it runs on every block
        // the browser's compressor adds its own make-up gain (+0.85 dB at these settings): taken back, so the
        // limiter only ever turns things down and its ceiling really is -1.5 dBFS
        const unmake = c.createGain(); unmake.gain.value = Math.pow(10, -0.85 / 20);
        master.connect(lim).connect(unmake).connect(room).connect(clip).connect(c.destination);
        this._post = clip; this._lim = lim;
      }
      return master;
    },
    // what actually goes out (after the limiter): for meters
    post() { this.master(); return this._post; },
    // the export format (Settings), 16-bit (dithered), 24-bit or 32-bit float
    exportBits() { try { return JSON.parse(localStorage.getItem("patchbay-settings") || "{}").exportBits || 24; } catch { return 24; } },
    // a WAV from channels of samples; 16-bit gets triangular dither, as mastering tools do
    wav(chs, sr, bits = this.exportBits()) {
      const n = chs[0].length, ch = chs.length, bps = bits / 8, float = bits === 32, v = new DataView(new ArrayBuffer(44 + n * ch * bps));
      const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      ws(0, "RIFF"); v.setUint32(4, 36 + n * ch * bps, true); ws(8, "WAVE"); ws(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, float ? 3 : 1, true); v.setUint16(22, ch, true);
      v.setUint32(24, sr, true); v.setUint32(28, sr * ch * bps, true); v.setUint16(32, ch * bps, true); v.setUint16(34, bits, true); ws(36, "data"); v.setUint32(40, n * ch * bps, true);
      for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += bps) {
        const x = chs[c][i];
        if (float) v.setFloat32(o, x, true);
        else if (bits === 24) { const s = Math.round(Math.max(-1, Math.min(1, x)) * 8388607); v.setUint8(o, s & 255); v.setUint8(o + 1, (s >> 8) & 255); v.setUint8(o + 2, (s >> 16) & 255); }
        else v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(x * 32767 + (Math.random() - Math.random())))), true);
      }
      return new Blob([v], { type: "audio/wav" });
    },
    async wake() {
      const c = this.ctx();
      if (c.state === "suspended") await c.resume();
      return c;
    },
    // size a canvas to its box (x2) only when that changes: setting the size, even to the same value, starts it over
    fit(c) {
      const W = Math.round(c.clientWidth * 2), H = Math.round(c.clientHeight * 2);
      if (c.width !== W) c.width = W;
      if (c.height !== H) c.height = H;
      return [W, H];
    },
    // still and silent: redraw only every 12th frame. resting(key, still) is true when this frame can be skipped
    resting(key, still) {
      const r = (this._rest = this._rest || new Map());
      if (!still) { r.set(key, 0); return false; }
      const n = (r.get(key) || 0) + 1; r.set(key, n);
      return n > 1 && n % 12 !== 0;
    },
    // drawing can rest: the tab is hidden, or the element's window is closed, folded or off screen
    setPerf(p) {
      if (p.visuals) perf.every = { full: 1, light: 2, low: 4 }[p.visuals] || 1;
      if (p.quality) { perf.eco = p.quality === "eco"; for (const r of shapers) { const n = r.deref(); if (n) OS.set.call(n, perf.eco ? "none" : n._want()); } }
    },
    idle(el) {
      if (document.hidden) return true;
      // Light and Low visuals: every canvas draws on the same frames, every 2nd or 4th
      if (perf.every > 1 && Math.round((document.timeline.currentTime || 0) / 16.667) % perf.every) return true;
      const w = el && el.closest && el.closest(".pb__win");
      return !!(w && (w.hidden || w.classList.contains("is-folded") || w.classList.contains("is-off")));
    },
    // a module's output guard: nothing below -1 dBFS is touched (the curve is a straight line there), louder
    // bends softly to a ceiling at full scale, so no cable carries more than 0 dBFS. 12 dB of room before the curve.
    // safe(ctx, node, oversample) connects node into it and returns its output (register that as the module's out).
    safe(c, node, os = "none") {
      if (!this._safeCurve) { const n = 4096, cv = new Float32Array(n); for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 4, a = Math.abs(x); cv[i] = a < 0.89 ? x : Math.sign(x) * (0.89 + 0.11 * Math.tanh((a - 0.89) / 0.11)); } this._safeCurve = cv; }
      const room = c.createGain(), sh = c.createWaveShaper(); room.gain.value = 1 / 4; sh.curve = this._safeCurve; sh.oversample = os;
      node.connect(room).connect(sh);
      return sh;
    },
    // module types the patch bay can make more of: init(root, name) builds one on fresh markup
    types: {},
    defineType(type, init) { this.types[type] = init; },
    unregister(name) { const m = mods.get(name); if (m && m.out) { try { m.out.disconnect(); } catch {} } mods.delete(name); this.route(); notify(); },
    register(name, mod) { mods.set(name, { ...(mods.get(name) || {}), ...mod }); this.route(); notify(); },
    publish(name, node) { this.register(name, { out: node }); },
    modules() { return [...mods.keys()].filter((n) => mods.get(n).out || mods.get(n).in || mods.get(n).midiIn || mods.get(n).midiOut); },
    module(name) { return mods.get(name) || null; },
    onChange(f) { listeners.add(f); },
    setCables(list, midi) {
      cables = list ? list.map((c) => c.slice()) : null;
      if (midi) midiCables = midi.map((c) => c.slice());
      this.route(); notify();
    },
    cables() { return cables; },
    midiCables() { return midiCables; },
    // listen to a module's output without being a cable (recording stems); kept through re-patching
    tap(name, node) { let s = taps.get(name); if (!s) taps.set(name, (s = new Set())); s.add(node); const m = mods.get(name); if (m && m.out) m.out.connect(node); },
    untap(name, node) { const s = taps.get(name); if (s) s.delete(node); const m = mods.get(name); if (m && m.out) { try { m.out.disconnect(node); } catch {} } },
    onMidi(f) { midiListeners.add(f); return () => midiListeners.delete(f); },
    // switched off: a module with an input passes it on to where its output goes (bypass); one without goes silent
    setBypass(name, on) { if (on) bypassed.add(name); else bypassed.delete(name); this.route(); notify(); },
    isBypassed(name) { return bypassed.has(name); },
    route() {
      const destsOf = (name, seen) => {
        const out = new Set();
        for (const [from, to] of cables) {
          if (from !== name) continue;
          if (to === "Output") { if (!bypassed.has("Output")) out.add(this.master()); continue; }
          const m = mods.get(to); if (!m || !m.in) continue;
          if (!bypassed.has(to)) { out.add(m.in); continue; }
          if (seen.has(to)) continue;
          seen.add(to); destsOf(to, seen).forEach((d) => out.add(d));
        }
        return out;
      };
      for (const [name, m] of mods) {
        if (!m.out) continue;
        try { m.out.disconnect(); } catch {}
        const tp = taps.get(name); if (tp) for (const n of tp) m.out.connect(n);
        if (bypassed.has(name)) continue;
        if (!cables) { m.out.connect(this.master()); continue; }
        destsOf(name, new Set([name])).forEach((d) => m.out.connect(d));
      }
    },
    // send a MIDI message from a module along its MIDI cables
    // a message may carry at: the AudioContext time it should sound. Modules registered with timed: true
    // schedule it themselves (sample-accurate); the rest are handed it when the moment comes.
    midi(from, msg) {
      if (bypassed.has(from)) return;
      midiListeners.forEach((f) => f(from, msg));
      for (const [f, to] of midiCables) {
        if (f !== from) continue;
        const m = mods.get(to);
        if (!m || !m.midiIn || bypassed.has(to)) continue;
        if (msg.at != null && !m.timed) {
          const wait = (msg.at - this.ctx().currentTime) * 1000;
          if (wait > 1) { setTimeout(() => m.midiIn(msg), wait); continue; }
        }
        m.midiIn(msg);
      }
    },
    // ---------- transport ----------
    transport() { return transport; },
    onTransport(f) { tListeners.add(f); },
    play(on = !transport.playing) {
      if (on && !transport.playing) transport.start = performance.now() + 60;
      transport.playing = on;
      if (!on) for (const m of mods.values()) if (m.midiIn) m.midiIn({ type: "panic" });
      tListeners.forEach((f) => f(transport));
    },
    setBpm(b) { const now = performance.now(), beats = transport.playing ? ((now - transport.start) / 60000) * transport.bpm : 0; transport.bpm = Math.max(30, Math.min(300, b)); if (transport.playing) transport.start = now - (beats / transport.bpm) * 60000; tListeners.forEach((f) => f(transport)); },
    // A rotary knob over a range input: drag up/down (shift for fine), wheel, double-click resets.
    knob(el, onInput) {
      const input = el.querySelector("input"), svg = el.querySelector("svg"), lo = +input.min, hi = +input.max;
      const pointer = el.querySelector("[data-ac-pointer]"), arc = el.querySelector("[data-ac-arc]");
      const pt = (deg) => { const r = (deg * Math.PI) / 180; return `${(24 + 20 * Math.sin(r)).toFixed(2)} ${(24 - 20 * Math.cos(r)).toFixed(2)}`; };
      const draw = () => {
        const a = -135 + (270 * (+input.value - lo)) / (hi - lo);
        if (pointer) pointer.setAttribute("transform", `rotate(${a} 24 24)`);
        // a value ring from the start of the travel to the pointer
        if (arc) arc.setAttribute("d", a <= -134.5 ? "" : `M ${pt(-135)} A 20 20 0 ${a + 135 > 180 ? 1 : 0} 1 ${pt(a)}`);
      };
      const set = (v) => { input.value = String(Math.round(Math.min(hi, Math.max(lo, v)))); input.dispatchEvent(new Event("input")); };
      input.addEventListener("input", () => { draw(); if (onInput) onInput(+input.value); });
      let drag = null;
      svg.addEventListener("pointerdown", (e) => { e.preventDefault(); svg.setPointerCapture(e.pointerId); drag = { y: e.clientY, v: +input.value }; input.focus({ preventScroll: true }); });
      svg.addEventListener("pointermove", (e) => { if (drag) set(drag.v + ((drag.y - e.clientY) / (e.shiftKey ? 600 : 150)) * (hi - lo)); });
      ["pointerup", "pointercancel"].forEach((t) => svg.addEventListener(t, () => { drag = null; }));
      svg.addEventListener("dblclick", () => set(+input.dataset.default));
      svg.addEventListener("wheel", (e) => { e.preventDefault(); set(+input.value - Math.sign(e.deltaY) * Math.max(1, (hi - lo) / 50)); }, { passive: false });
      draw();
      return { set, get: () => +input.value };
    },
    // Schedules something on every step of the transport (steps per beat), with a short lookahead.
    // cb(stepIndex, whenMs) runs a little ahead; use setTimeout(whenMs - now) to fire on time.
    stepper(stepsPerBeat, cb) {
      let next = 0;
      const tick = () => {
        if (!transport.playing) { next = 0; return; }
        const now = performance.now(), stepMs = 60000 / transport.bpm / stepsPerBeat;
        if (!next) next = 0;
        let idx = Math.floor((now - transport.start) / stepMs);
        if (next <= idx) next = Math.max(idx, 0);
        while (transport.start + next * stepMs < now + 100) { cb(next, transport.start + next * stepMs, stepMs); next++; }
      };
      setInterval(tick, 25);
      tListeners.add((t) => { if (t.playing) { next = 0; tick(); } });
    },
  };
})();
