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
    // the level is followed every sample; the gain is worked out every 16 samples (a third of a millisecond,
    // far quicker than the attack) and glided between, which saves a log and a power per sample
    const n = x[0].length, B = 16, aA16 = Math.pow(aA, B), aRf16 = Math.pow(aRf, B), aRs16 = Math.pow(aRs, B), aH16 = Math.pow(aH, B), a16 = Math.pow(0.999, B);
    let g0 = this.g === undefined ? 1 : this.g;
    for (let i0 = 0; i0 < n; i0 += B) {
      for (let i = i0; i < i0 + B; i++) { let s = 0; for (let c = 0; c < x.length; c++) s += x[c][i] * x[c][i]; this.env = aE * this.env + (1 - aE) * (s / x.length); }
      this.amt = target + (this.amt - target) * a16;
      const T = -36 * this.amt, R = 1 + 7 * this.amt, makeup = -T * (1 - 1 / R) * 0.5;
      const over = 10 * Math.log10(this.env + 1e-12) - T;
      let want;
      if (over <= -knee / 2) want = 0;
      else if (over >= knee / 2) want = over * (1 - 1 / R);
      else { const o = over + knee / 2; want = ((1 - 1 / R) * o * o) / (2 * knee); }
      if (want > this.gr) this.gr = aA16 * this.gr + (1 - aA16) * want;
      else { const aR = aRf16 + (aRs16 - aRf16) * this.hold; this.gr = aR * this.gr + (1 - aR) * want; }
      this.hold = aH16 * this.hold + (1 - aH16) * (this.gr > 2 ? 1 : 0);
      const g1 = Math.pow(10, (makeup - this.gr) / 20), dg = (g1 - g0) / B;
      for (let c = 0; c < y.length; c++) { const xi = x[Math.min(c, x.length - 1)], yc = y[c]; let g = g0; for (let i = i0; i < i0 + B; i++) { g += dg; yc[i] = xi[i] * g; } }
      g0 = g1;
    }
    this.g = g0;
    return true;
  }
});
