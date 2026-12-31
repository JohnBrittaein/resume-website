// One of our own modules in a browser: its C++ (dsp/modules), compiled by tools/build-wasm.mjs, in the audio thread. What
// the functions of the compiled file do is said in wasm/plug.h; ui/js/module-web.js is the page's side of this.
const BLOCK = 128;
registerProcessor("pl-module", class extends AudioWorkletProcessor {
  constructor({ processorOptions: { code, bytes, ins = 0, outs = 0, device = false } }) {
    super(); const made = code || new WebAssembly.Module(bytes);
    // it asks for a place to write errors to, and to be told when its memory has grown: neither is needed here
    const needs = {}; for (const { module, name } of WebAssembly.Module.imports(made)) (needs[module] ||= {})[name] = () => 0;
    const x = (this.x = new WebAssembly.Instance(made, needs).exports); x._initialize(); x.start(sampleRate); this.sound = x.sound() / 4; const late = x.late(); if (late) this.port.postMessage({ late: late / sampleRate }); this.given = x.notes() / 4;
    this.ins = ins; this.outs = outs; this.device = device; // how many jacks it has beside the main ones; device: after them comes the audio input
    this.on = true; this.notes = []; // on their way: [when, status, a, b], in the order of time
    this.frame = 0; this.next = 0; // this block's first, and the one after it. Chrome's own count can stand still for a block or two while the page connects other nodes, though the sound goes on
    this.playing = false; this.bpm = 110; this.beat = 0; this.behind = 0; this.toEar = 0; this.told = null; this.cabled = 0; // behind: beats to be made up for; cabled: which of the other outputs have a cable
    this.long = []; this.at = 0; // messages that come bit by bit, and how far the first of them has got
    const take = this.port.onmessage = ({ data: m }) => {
      if (m.helper) m.helper.onmessage = take; // the worker with its slow work (work.js)
      if (m.bit) { this.long.push(m); return; }
      if (m.knobs) for (const [i, to] of m.knobs) x.knob(i, to);
      if (m.message) { const at = x.room(m.message.length) / 4; this.memory().set(m.message, at); x.tell(m.kind); }
      if (m.note) { let k = this.notes.length; while (k > 0 && this.notes[k - 1][0] > m.note[0]) k--; this.notes.splice(k, 0, m.note); }
      if (m.transport) this.told = m.transport;
      if (m.act) x.act(m.act); if ("cabled" in m) this.cabled = m.cabled;
      if ("on" in m && m.on !== this.on) { this.on = m.on; this.notes = []; if (!m.on) x.reset(); }
    };
  }

  // the next bit of a long message
  bit() {
    const { kind, message } = this.long[0], n = Math.min(32768, message.length - this.at); if (!this.at) this.x.begin(message.length);
    const at = this.x.more(n) / 4; this.memory().set(message.subarray(this.at, this.at + n), at); this.at += n; if (this.at === message.length) { this.x.tell(kind); this.long.shift(); this.at = 0; }
  }

  // its memory as numbers. When that grows, it becomes another one
  memory() { const b = this.x.memory.buffer; if (!this.floats || this.floats.buffer !== b) { this.floats = new Float32Array(b); this.ints = new Int32Array(b); } return this.floats; }

  // where the transport is: at the time `at` it is at `beat`. It is told with Play, Stop and a change of tempo. The last takes
  // effect a moment after it was made; that is made up for by going a little faster or slower, so that no step is skipped
  follow({ playing, bpm, beat, at, toEar }) {
    const is = beat + ((this.frame / sampleRate - at) * bpm) / 60, off = ((is - this.beat) * 60) / bpm;
    if (playing !== this.playing || (playing && Math.abs(off) > 0.05)) { if (playing) this.beat = is; this.behind = 0; } else this.behind = playing && Math.abs(off) > 5e-4 ? is - this.beat : 0;
    this.playing = playing; this.bpm = bpm; this.toEar = toEar;
  }

  process([from, ...more], [to, ticks, ...others]) {
    const x = this.x, n = to[0].length; this.frame = Math.max(currentFrame, this.next); this.next = this.frame + n; const now = this.frame / sampleRate; if (this.told) { this.follow(this.told); this.told = null; } if (this.long.length) this.bit(); if (!this.on) return true;
    let m = this.memory(), used = 0; const side = (sound, c, k) => { const s = sound[c] || sound[0], at = this.sound + BLOCK * k; if (s) m.set(s, at); else m.fill(0, at, at + BLOCK); };
    side(from, 0, 0); side(from, 1, 1); for (let i = 0; i < this.ins; i++) if (more[i].length) { used |= 1 << i; side(more[i], 0, 5 + 2 * i); side(more[i], 1, 6 + 2 * i); }
    if (this.device) for (const c of [0, 1]) side(more[this.ins], c, 5 + 2 * (this.ins + this.outs) + c);
    for (const end = now + n / sampleRate; this.notes.length && this.notes[0][0] < end;) { const [when, ...b] = this.notes.shift(); x.midi(Math.max(0, Math.min(n - 1, Math.round((when - now) * sampleRate))), ...b); }
    const step = (n * this.bpm) / 60 / sampleRate, faster = Math.max(-5e-4, Math.min(5e-4, this.behind / step)), notes = x.process(n, this.bpm * (1 + faster), this.beat, this.playing, this.toEar, used, this.cabled); this.beat += step * (1 + faster); this.behind -= step * faster;
    m = this.memory(); const out = (k) => m.subarray(this.sound + BLOCK * k, this.sound + BLOCK * k + n); to[0].set(out(2)); if (to[1]) to[1].set(out(3)); if (ticks && ticks[0]) ticks[0].set(out(4));
    for (let i = 0; i < this.outs; i++) if ((this.cabled >> i) & 1) for (let c = 0; c < 2; c++) others[i][c].set(out(5 + 2 * (this.ins + i) + c));
    if (notes) this.port.postMessage({ notes: Array.from({ length: notes }, (_, k) => { const [at, ...b] = this.ints.subarray(this.given + 4 * k, this.given + 4 * k + 4); return [now + at / sampleRate, ...b]; }) });
    const size = x.news(); if (size) { const at = x.said() / 4; this.port.postMessage({ news: this.memory().slice(at, at + size) }); }
    return true;
  }
});
