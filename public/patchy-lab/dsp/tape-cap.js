// The patch bay Recorder's capture: posts a track's input from a start frame on, with the frame each piece began at, so
// takes land on the tape sample-accurately (src/js/tape.js). size: how many samples to a piece, or every block by itself;
// the last piece comes when the start is moved away again.
// Blocks are counted here: while the page connects other nodes, Chrome's own count can stand still for a block or two,
// though the sound goes on. Told so, the tape had one block over another, and a gap after them.
registerProcessor("tape-cap", class extends AudioWorkletProcessor {
  constructor({ processorOptions: { size = 128 } = {} } = {}) { super(); this.size = size; this.from = Infinity; this.next = 0; this.n = 0; this.port.onmessage = (e) => { this.give(); this.from = e.data; }; }
  give() {
    if (!this.n) return; const l = this.l.slice(0, this.n), r = this.r.slice(0, this.n); this.n = 0; this.port.postMessage({ t: this.t, l, r }, [l.buffer, r.buffer]);
  }
  process(ins) {
    const t = Math.max(currentFrame, this.next); this.next = t + 128;
    if (t + 128 > this.from) {
      if (!this.l) { this.l = new Float32Array(this.size); this.r = new Float32Array(this.size); }
      if (this.n && t !== this.t + this.n) this.give(); if (!this.n) this.t = t;
      const i = ins[0], l = i && i[0]; if (l) { this.l.set(l, this.n); this.r.set(i[1] || l, this.n); } else { this.l.fill(0, this.n, this.n + 128); this.r.fill(0, this.n, this.n + 128); }
      this.n += 128; if (this.n + 128 > this.size) this.give();
    }
    return true;
  }
});
