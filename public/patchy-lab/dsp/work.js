// The slow work of one of our own modules in a browser: its C++ (wasm/work.h), compiled, in a worker. It is sent
// { code: the compiled file's address, rate } first, then { knobs }, { kind, message } and { asleep }; what comes out for the audio
// thread goes straight there by `port`, and what is for the window back to the page.
let x = null, port = null, aside = 0, way = 0, busy = false, again = false, timer = 0; const early = []; // way: 0 as it is written, 1 stopping in the middle, 2 taking it up again there
const floats = (at, n) => new Float32Array(x.memory.buffer, at, n).slice();
const page = {
  now: () => performance.now() / 1000,
  pause() { if (way === 2) { x.asyncify_stop_rewind(); way = 0; } else { x.asyncify_start_unwind(aside); way = 1; } },
  play(kind, at, n) { const message = floats(at, n); port.postMessage({ kind, message, bit: true }, [message.buffer]); },
  show(kind, at, n) { const v = floats(at, n); postMessage({ kind, v }, [v.buffer]); },
};
// until everything that has been sent so far has arrived
const turn = new MessageChannel(); let turned = null; turn.port1.onmessage = () => turned(); const others = () => new Promise((f) => { turned = f; turn.port2.postMessage(0); });
async function go() {
  if (!x) return; again = true; if (busy) return; busy = true; clearTimeout(timer); let after = 0;
  while (again) { again = false; after = x.run(); while (way === 1) { x.asyncify_stop_unwind(); await others(); way = 2; x.asyncify_start_rewind(aside); after = x.run(); } }
  busy = false; if (after > 0) timer = setTimeout(go, after * 1000);
}
function take(m) {
  let due = false;
  if (m.knobs) for (const [i, to] of m.knobs) due = x.knob(i, to) > 0 || due;
  if (m.message) { const at = x.room(m.message.length); new Float32Array(x.memory.buffer, at, m.message.length).set(m.message); x.tell(m.kind); due = true; }
  if ("asleep" in m) { x.sleep(m.asleep); due = true; }
  if (due) go();
}
onmessage = async ({ data: m }) => {
  if (!m.code) { if (x) take(m); else early.push(m); return; }
  port = m.port; const code = await WebAssembly.compile(await (await fetch(m.code)).arrayBuffer()), needs = { page }; for (const { module, name } of WebAssembly.Module.imports(code)) (needs[module] ||= {})[name] ||= () => 0;
  const made = (await WebAssembly.instantiate(code, needs)).exports; made._initialize(); made.start(m.rate); aside = made.place(); x = made; early.forEach(take);
};
