// Beatpler's kits and samples, in a worker: the app's own C++ (dsp/modules/beatpler/store.h), compiled; wasm/beatpler-store.cpp
// says what its functions do. ui/modules/beatpler/web-samples.js asks { id, what, name, ... } and is answered { id, result };
// nothing at all means that there is no such sample here.
let x = null;
const ready = fetch("beatpler-store.wasm" + self.location.search).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b)).then(async (code) => {
  const needs = {}; for (const { module, name } of WebAssembly.Module.imports(code)) (needs[module] ||= {})[name] = () => 0;
  x = (await WebAssembly.instantiate(code, needs)).exports; x._initialize(); x.limit(30e6); // numbers kept: five minutes of stereo
});
const call = (name) => { const b = new TextEncoder().encode(name), at = x.text(b.length); new Uint8Array(x.memory.buffer, at, b.length).set(b); };
const words = (n) => { const at = x.text(n); return new TextDecoder().decode(new Uint8Array(x.memory.buffer, at, n)); }, numbers = (n) => { const at = x.room(n); return new Float32Array(x.memory.buffer, at, n).slice(); };
const can = {
  keep({ left, right, rate }) { const n = left.length, at = x.room(right ? 2 * n : n), m = new Float32Array(x.memory.buffer, at); m.set(left); if (right) m.set(right, n); x.keep(n, right ? 2 : 1, rate); return true; },
  look() { return x.has() ? words(x.look()) : undefined; },
  wave({ from, to, parts }) { return x.has() ? Array.from(numbers(x.wave(from, to, parts)), (v) => Math.round(127 * Math.max(-1, Math.min(1, v)))) : undefined; },
  packed({ slot, converter }) { return x.has() ? numbers(x.packed(slot, converter)) : undefined; },
};
onmessage = async ({ data: { id, what, name, ...q } }) => { await ready; call(name); const result = can[what](q); postMessage({ id, result }, result instanceof Float32Array ? [result.buffer] : []); };
