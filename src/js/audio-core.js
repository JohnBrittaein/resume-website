// Shared pieces for the browser instruments (Resynth, Wind Generator, Roomverb, the patch bay's
// utilities): one AudioContext for the page, a knob that works on any range input, and a routing
// layer. Each module registers its output (and input, if it takes one) under a name. Normally
// every output plays into the master; on the patch bay page, cables decide where each output goes.
const AudioCore = (() => {
  let ctx = null, master = null, cables = null;
  const mods = new Map(), listeners = new Set();
  const notify = () => listeners.forEach((f) => f());
  return {
    // the page's AudioContext, created on first use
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
    // A module: { out: AudioNode, in?: AudioNode }. The core owns the out node's connections.
    register(name, mod) { mods.set(name, mod); this.route(); notify(); },
    publish(name, node) { this.register(name, { out: node }); },
    modules() { return [...mods.keys()]; },
    module(name) { return mods.get(name) || null; },
    onChange(f) { listeners.add(f); },
    // cables: null (everything to the master) or a list of [from, to] module names ("Output" is the master)
    setCables(list) { cables = list ? list.map((c) => c.slice()) : null; this.route(); notify(); },
    cables() { return cables; },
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
    // A rotary knob over a range input: drag up/down (shift for fine), wheel, double-click resets.
    // Markup: <label data-ac-knob><input type="range" ...><svg viewBox="0 0 48 48">... [data-ac-pointer] ...</svg></label>
    knob(el, onInput) {
      const input = el.querySelector("input"), svg = el.querySelector("svg"), lo = +input.min, hi = +input.max;
      const pointer = el.querySelector("[data-ac-pointer]");
      const draw = () => {
        const a = -135 + (270 * (+input.value - lo)) / (hi - lo);
        if (pointer) pointer.setAttribute("transform", `rotate(${a} 24 24)`);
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
  };
})();
