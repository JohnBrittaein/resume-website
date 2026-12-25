// Shared pieces for the browser instruments (Wind Generator, Roomverb, and later Resynth):
// one AudioContext for the page, a knob that works on any range input, and a small registry
// so one instrument can offer its output as a source for another.
const AudioCore = (() => {
  let ctx = null, master = null;
  const outputs = new Map(), listeners = new Set();
  return {
    // the page's AudioContext, created on first use
    ctx() {
      if (!ctx) ctx = new AudioContext({ latencyHint: "interactive" });
      return ctx;
    },
    // everything plays into one master output; the patch bay reroutes instruments away from it
    master() {
      if (!master) { const c = this.ctx(); master = c.createGain(); master.connect(c.destination); }
      return master;
    },
    async wake() {
      const c = this.ctx();
      if (c.state === "suspended") await c.resume();
      return c;
    },
    // Instruments publish an output node under a name; others can list and connect to them.
    publish(name, node) { outputs.set(name, node); listeners.forEach((f) => f()); },
    unpublish(name) { outputs.delete(name); listeners.forEach((f) => f()); },
    sources() { return [...outputs.keys()]; },
    source(name) { return outputs.get(name) || null; },
    onSources(f) { listeners.add(f); },
    // A rotary knob over a range input: drag up/down (shift for fine), wheel, double-click resets.
    // Markup: <label data-ac-knob><input type="range" ...><svg viewBox="0 0 48 48">... .ac-pointer ...</svg></label>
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
