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
  const mods = new Map(), listeners = new Set(), tListeners = new Set();
  const notify = () => listeners.forEach((f) => f());
  // transport: tempo and play state shared by everything that steps in time
  const transport = { bpm: 110, playing: false, start: 0 };
  return {
    ctx() {
      if (!ctx) ctx = new AudioContext({ latencyHint: "interactive" });
      return ctx;
    },
    master() {
      if (!master) { const c = this.ctx(); master = c.createGain(); master.connect(c.destination); }
      return master;
    },
    async wake() {
      const c = this.ctx();
      if (c.state === "suspended") await c.resume();
      return c;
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
    route() {
      for (const [name, m] of mods) {
        if (!m.out) continue;
        try { m.out.disconnect(); } catch {}
        if (!cables) { m.out.connect(this.master()); continue; }
        for (const [from, to] of cables) {
          if (from !== name) continue;
          const dest = to === "Output" ? this.master() : mods.get(to) && mods.get(to).in;
          if (dest) m.out.connect(dest);
        }
      }
    },
    // send a MIDI message from a module along its MIDI cables
    midi(from, msg) {
      for (const [f, to] of midiCables) {
        if (f !== from) continue;
        const m = mods.get(to);
        if (m && m.midiIn) m.midiIn(msg);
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
