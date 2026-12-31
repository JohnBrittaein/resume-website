// The patch bay Recorder's capture: posts every block of a track's input from a start frame on,
// with the frame it began at, so takes land on the tape sample-accurately (src/js/tape.js).
// Blocks are counted here: while the page connects other nodes, Chrome's own count can stand still for a block or two,
// though the sound goes on. Told so, the tape had one block over another, and a gap after them.
registerProcessor("tape-cap", class extends AudioWorkletProcessor {
  constructor() { super(); this.from = Infinity; this.next = 0; this.port.onmessage = (e) => { this.from = e.data; }; }
  process(ins) {
    const t = Math.max(currentFrame, this.next); this.next = t + 128;
    if (t + 128 > this.from) {
      const i = ins[0], l = i && i[0] ? i[0] : new Float32Array(128), r = i && i[1] ? i[1] : l;
      this.port.postMessage({ t, l: l.slice(0), r: r.slice(0) });
    }
    return true;
  }
});
