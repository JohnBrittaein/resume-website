// Sample-accurate peak meters: one node with 16 inputs (one per audio cable source), posting the largest
// absolute sample on each over every ~40 ms. One node instead of one per cable keeps the audio thread light.
class Peak extends AudioWorkletProcessor {
  constructor() { super(); this.pk = new Float32Array(16); this.n = 0; this.len = Math.round(sampleRate * 0.04); }
  process(inputs) {
    const pk = this.pk;
    for (let k = 0; k < inputs.length && k < 16; k++) {
      const inp = inputs[k]; if (!inp || !inp.length) continue;
      let m = pk[k];
      for (let c = 0; c < inp.length; c++) { const ch = inp[c]; for (let i = 0; i < ch.length; i++) { const a = ch[i] < 0 ? -ch[i] : ch[i]; if (a > m) m = a; } }
      pk[k] = m;
    }
    this.n += 128;
    if (this.n >= this.len) { this.port.postMessage(pk.slice()); pk.fill(0); this.n = 0; }
    return true;
  }
}
registerProcessor("pb-peak", Peak);
