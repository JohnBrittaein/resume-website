// A sample-accurate peak meter: the largest absolute sample over every ~40 ms, posted to the page.
// Patchy Lab puts one on each audio cable's source to find where the level runs hot.
class Peak extends AudioWorkletProcessor {
  constructor() { super(); this.pk = 0; this.n = 0; this.len = Math.round(sampleRate * 0.04); }
  process(inputs) {
    const inp = inputs[0];
    if (inp && inp.length) {
      const m = inp[0].length;
      for (let c = 0; c < inp.length; c++) { const ch = inp[c]; for (let i = 0; i < m; i++) { const a = ch[i] < 0 ? -ch[i] : ch[i]; if (a > this.pk) this.pk = a; } }
      this.n += m;
    } else this.n += 128;
    if (this.n >= this.len) { this.port.postMessage(this.pk); this.pk = 0; this.n = 0; }
    return true;
  }
}
registerProcessor("pb-peak", Peak);
