// The Multitrack strips' compressor: one Amount knob. It listens to the average level (RMS over about
// 10 ms, both channels together) rather than every peak, bends into compression over a soft 6 dB knee,
// and lets go quickly after a short peak but more slowly the longer it has been working (like the
// program-dependent release of the classic studio compressors). Make-up gain is automatic.
registerProcessor("pb-comp", class extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: "amount", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" }];
  }
  constructor() { super(); this.env = 0; this.gr = 0; this.hold = 0; this.amt = 0; }
  process(ins, outs, p) {
    const x = ins[0], y = outs[0];
    if (!x || !x.length) return true;
    const target = p.amount[0];
    if (target < 0.001 && this.amt < 0.001 && this.gr < 0.01) {
      for (let c = 0; c < y.length; c++) y[c].set(x[Math.min(c, x.length - 1)]);
      return true;
    }
    const sr = sampleRate, aE = Math.exp(-1 / (0.01 * sr)), aA = Math.exp(-1 / (0.008 * sr)), aRf = Math.exp(-1 / (0.08 * sr)), aRs = Math.exp(-1 / (0.9 * sr)), aH = Math.exp(-1 / (1.5 * sr)), knee = 6;
    const n = x[0].length;
    for (let i = 0; i < n; i++) {
      this.amt += (target - this.amt) * 0.001;
      const T = -36 * this.amt, R = 1 + 7 * this.amt, makeup = -T * (1 - 1 / R) * 0.5;
      let s = 0; for (let c = 0; c < x.length; c++) s += x[c][i] * x[c][i];
      this.env = aE * this.env + (1 - aE) * (s / x.length);
      const over = 10 * Math.log10(this.env + 1e-12) - T;
      let want;
      if (over <= -knee / 2) want = 0;
      else if (over >= knee / 2) want = over * (1 - 1 / R);
      else { const o = over + knee / 2; want = ((1 - 1 / R) * o * o) / (2 * knee); }
      if (want > this.gr) this.gr = aA * this.gr + (1 - aA) * want;
      else { const aR = aRf + (aRs - aRf) * this.hold; this.gr = aR * this.gr + (1 - aR) * want; }
      this.hold = aH * this.hold + (1 - aH) * (this.gr > 2 ? 1 : 0);
      const g = Math.pow(10, (makeup - this.gr) / 20);
      for (let c = 0; c < y.length; c++) y[c][i] = x[Math.min(c, x.length - 1)][i] * g;
    }
    return true;
  }
});
