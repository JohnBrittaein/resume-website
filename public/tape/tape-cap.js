// The patch bay Recorder's capture: posts every block of a track's input from a start frame on,
// with the frame it began at, so takes land on the tape sample-accurately (src/js/tape.js).
registerProcessor("tape-cap", class extends AudioWorkletProcessor {
  constructor() { super(); this.from = Infinity; this.port.onmessage = (e) => { this.from = e.data; }; }
  process(ins) {
    if (currentFrame + 128 > this.from) {
      const i = ins[0], l = i && i[0] ? i[0] : new Float32Array(128), r = i && i[1] ? i[1] : l;
      this.port.postMessage({ t: currentFrame, l: l.slice(0), r: r.slice(0) });
    }
    return true;
  }
});
