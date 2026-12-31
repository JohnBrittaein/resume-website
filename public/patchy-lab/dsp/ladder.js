// The patch bay Filter: a four-pole ladder in the manner of the classic transistor ladder, run at twice
// the sample rate. The input and the feedback go through a soft saturation, so the resonance thickens
// and sings instead of turning harsh. Low-pass is the ladder's last stage; high-pass and band-pass are
// mixes of its stages. Cutoff and resonance glide, so moving them never clicks.
registerProcessor("pb-ladder", class extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "cutoff", defaultValue: 2000, minValue: 20, maxValue: 20000, automationRate: "k-rate" },
      { name: "res", defaultValue: 0.2, minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "drive", defaultValue: 1, minValue: 0.5, maxValue: 8, automationRate: "k-rate" },
      { name: "mode", defaultValue: 0, minValue: 0, maxValue: 2, automationRate: "k-rate" },
    ];
  }
  constructor() {
    super();
    this.s = [new Float64Array(4), new Float64Array(4)];
    this.y4 = [0, 0];
    this.last = [0, 0];
    this.fc = 2000; this.k = 0.8;
  }
  process(ins, outs, p) {
    const input = ins[0], output = outs[0];
    if (!input || !input.length) return true;
    const fs2 = sampleRate * 2, mode = Math.round(p.mode[0]), drive = p.drive[0];
    const fcT = Math.min(p.cutoff[0], fs2 * 0.45), kT = p.res[0] * 3.9;
    const norm = 1 / Math.max(1, drive); // unity gain at normal levels whatever the Drive (it saturates more, it isn't louder)
    for (let c = 0; c < output.length; c++) {
      const x = input[Math.min(c, input.length - 1)], y = output[c], s = this.s[c];
      let fc = this.fc, k = this.k, y4 = this.y4[c], prev = this.last[c];
      for (let i = 0; i < x.length; i++) {
        // glide toward the set cutoff and resonance (no zipper steps)
        fc += (fcT - fc) * 0.002; k += (kT - k) * 0.002;
        const g = Math.tan((Math.PI * fc) / fs2), G = g / (1 + g);
        let acc = 0;
        for (let o = 0; o < 2; o++) {
          // two steps per sample: the input halfway, then the sample itself
          const xin = o === 0 ? (prev + x[i]) * 0.5 : x[i];
          const u = Math.tanh(drive * xin - k * y4);
          let v = (u - s[0]) * G, a = v + s[0]; s[0] = a + v;
          v = (a - s[1]) * G; const b = v + s[1]; s[1] = b + v;
          v = (b - s[2]) * G; const d = v + s[2]; s[2] = d + v;
          v = (d - s[3]) * G; y4 = v + s[3]; s[3] = y4 + v;
          const out = mode === 1 ? u - 4 * a + 6 * b - 4 * d + y4 : mode === 2 ? 2 * (b - d) : y4;
          acc += out;
        }
        prev = x[i];
        // the passband drops as the resonance rises: give some back, as the hardware does
        y[i] = acc * 0.5 * norm * (mode === 0 ? 1 + k * 0.45 : 1);
      }
      this.y4[c] = y4; this.last[c] = prev;
      if (c === output.length - 1) { this.fc = fc; this.k = k; }
    }
    return true;
  }
});
