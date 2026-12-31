// Bounce: every sound drops a ball and each bounce is a repeat. A ball bouncing with restitution e lands
// after intervals t0, t0·e, t0·e², … (they shrink, so the repeats speed up) and each landing is softer by e.
// Fall plays that pattern; Rise plays it backwards (fast and quiet first, swelling to the big one).
// Later bounces are duller, and Tilt rolls the ball toward one side. The repeats are taps on one delay
// line (no feedback), so the pattern is exact. Onsets are reported so the page can drop a ball.
// Messages in: { t0, e, tilt, rise }. Out: { taps: [{ t, g, p }] } when the pattern changes, { hit: lvl }.
const SLOTS = 24, A = 0.8;
class Bounce extends AudioWorkletProcessor {
  constructor() {
    super();
    const sr = sampleRate;
    this.N = Math.ceil(sr * 8.5);
    this.buf = new Float32Array(this.N); this.w = 0;
    this.t = new Float32Array(SLOTS); this.tT = new Float32Array(SLOTS);
    this.g = new Float32Array(SLOTS); this.gT = new Float32Array(SLOTS);
    this.pl = new Float32Array(SLOTS); this.pr = new Float32Array(SLOTS);
    this.c = new Float32Array(SLOTS); this.z = new Float32Array(SLOTS);
    this.p = { t0: 0.245, e: 0.74, tilt: 0, rise: false };
    this.fast = 0; this.slow = 0; this.hold = 0;
    this.pattern(true);
    this.port.onmessage = (e) => { Object.assign(this.p, e.data); this.pattern(false); };
  }
  pattern(snap) {
    const { t0, e, tilt, rise } = this.p, sr = sampleRate;
    const iv = [], gs = [];
    let g = A, T = 0, d = t0;
    for (let k = 0; k < SLOTS && g > 0.004; k++) {
      if (T + d > 8) break;
      iv.push(d); gs.push(g); T += d; d *= e; g *= e;
      if (d < 0.004) break;
    }
    if (rise) { iv.reverse(); gs.reverse(); }
    const taps = [], total = iv.reduce((x, y) => x + y, 0) || 1;
    T = 0;
    for (let k = 0; k < SLOTS; k++) {
      if (k < iv.length) {
        T += iv[k];
        const g = gs[k], dull = 1 - g / A, q = T / total;
        // the ball travels across as it bounces, rolling toward the low side when the floor tilts
        const pan = Math.max(-1, Math.min(1, (1 - Math.abs(tilt)) * (-0.4 + 0.8 * q) + tilt * q));
        const cut = 14000 * Math.pow(0.22, dull);
        this.tT[k] = T * sr; this.gT[k] = g;
        this.pl[k] = Math.cos(((pan + 1) * Math.PI) / 4); this.pr[k] = Math.sin(((pan + 1) * Math.PI) / 4);
        this.c[k] = 1 - Math.exp((-6.2832 * cut) / sr);
        taps.push({ t: T, g, p: pan });
      } else this.gT[k] = 0;
      if (snap) { this.t[k] = this.tT[k]; this.g[k] = this.gT[k]; }
    }
    this.port.postMessage({ taps });
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0], L = out[0], R = out[1] || out[0], n = L.length, sr = sampleRate, N = this.N;
    const kt = 1 / (0.08 * sr), kg = 1 / (0.02 * sr), fa = 1 / (0.001 * sr), fr = 1 / (0.03 * sr), sl = 1 / (0.3 * sr);
    for (let s = 0; s < n; s++) {
      let x = 0;
      if (inp && inp.length) { for (let c = 0; c < inp.length; c++) x += inp[c][s]; x /= inp.length; }
      this.buf[this.w] = x;
      // onsets: a fast envelope jumping well above a slow one
      const ax = Math.abs(x);
      this.fast += (ax - this.fast) * (ax > this.fast ? fa : fr);
      this.slow += (ax - this.slow) * sl;
      if (this.hold > 0) this.hold--;
      else if (this.fast > 0.02 && this.fast > this.slow * 2.2) { this.port.postMessage({ hit: Math.min(1, this.fast * 2) }); this.hold = Math.round(sr * 0.09); }
      let l = 0, r = 0;
      for (let k = 0; k < SLOTS; k++) {
        this.g[k] += (this.gT[k] - this.g[k]) * kg;
        if (this.g[k] < 1e-4 && this.gT[k] === 0) continue;
        this.t[k] += (this.tT[k] - this.t[k]) * kt;
        let p = this.w - this.t[k]; while (p < 0) p += N;
        const i = p | 0, f = p - i, a = this.buf[i], b = this.buf[i + 1 === N ? 0 : i + 1];
        this.z[k] += (a + (b - a) * f - this.z[k]) * this.c[k];
        const y = this.z[k] * this.g[k];
        l += y * this.pl[k]; r += y * this.pr[k];
      }
      L[s] = l; R[s] = r;
      this.w = this.w + 1 === N ? 0 : this.w + 1;
    }
    return true;
  }
}
registerProcessor("pb-bounce", Bounce);
