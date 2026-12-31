// Stereo noise for the Wind Generator in a browser: pink (Paul Kellet's filter) or white, two independent sources
// mixed by width (0 = the same noise in both ears, 1 = fully independent).
class WindNoise extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pink = true;
    this.width = 0.7;
    this.on = true;
    this.b = [new Float32Array(7), new Float32Array(7)];
    this.seed = [0x1234567, 0x7654321];
    this.port.onmessage = (e) => { const m = e.data; if ("pink" in m) this.pink = m.pink; if ("width" in m) this.width = m.width; if ("on" in m) this.on = m.on; };
  }
  white(c) {
    let s = this.seed[c];
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    this.seed[c] = s;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  }
  pinkSample(c) {
    const b = this.b[c], w = this.white(c);
    b[0] = 0.99886 * b[0] + w * 0.0555179;
    b[1] = 0.99332 * b[1] + w * 0.0750759;
    b[2] = 0.969 * b[2] + w * 0.153852;
    b[3] = 0.8665 * b[3] + w * 0.3104856;
    b[4] = 0.55 * b[4] + w * 0.5329522;
    b[5] = -0.7616 * b[5] - w * 0.016898;
    const out = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362;
    b[6] = w * 0.115926;
    return out * 0.11;
  }
  process(_, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0];
    if (!this.on) { L.fill(0); if (R !== L) R.fill(0); return true; }
    const w = this.width;
    for (let i = 0; i < L.length; i++) {
      const a = this.pink ? this.pinkSample(0) : this.white(0) * 0.35, b = this.pink ? this.pinkSample(1) : this.white(1) * 0.35;
      const m = 0.5 * (a + b), s = 0.5 * (a - b) * w;
      // keep the level the same at any width
      const norm = 1 / Math.sqrt(0.5 + 0.5 * w * w);
      L[i] = (m + s) * norm;
      if (R !== L) R[i] = (m - s) * norm;
    }
    return true;
  }
}
registerProcessor("wind-noise", WindNoise);
