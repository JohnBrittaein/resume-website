// Tape Loop: a loop of tape past one record head and four movable playback heads.
// The loop's length is the tape speed (changing it bends the pitch, as varispeed does); each head reads
// the tape a fraction of the loop after the record head. What the heads play is fed back to the record
// head through the tape's own losses: top end, low end, saturation. Age wears the tape: duller, more
// wow and flutter, dropouts and a little hiss. Splice puts in a fresh loop.
// Messages in: { len, fb, age, heads: [{ pos, on }], splice }. Out (about 25 a second): the level printed
// on the tape in 5 ms bins, the newest bin's index, the current length and each head's level.
class TapeLoop extends AudioWorkletProcessor {
  constructor() {
    super();
    const sr = sampleRate;
    this.N = Math.ceil(sr * 3.2);
    this.buf = new Float32Array(this.N);
    this.w = 0;
    this.len = 0.53; this.lenS = 0.53; this.fb = 0.45; this.age = 0.3; this.wear = 0.3;
    this.heads = [{ pos: 0.36, on: true }, { pos: 0.72, on: true }, { pos: 1, on: false }, { pos: 0.5, on: false }];
    this.hg = new Float32Array(4); this.hl = new Float32Array(4);
    this.PAN = [-0.55, 0.55, -0.2, 0.2].map((p) => [Math.cos(((p + 1) * Math.PI) / 4), Math.sin(((p + 1) * Math.PI) / 4)]);
    this.lp = 0; this.hp = 0; this.hpx = 0;
    this.ph1 = 0; this.ph2 = 0; this.drift = 0; this.driftT = 0;
    this.drop = 1; this.dropT = 1; this.dropLeft = 0;
    this.env = 0;
    this.binLen = Math.round(sr * 0.005); this.binN = 0; this.binPk = 0;
    this.bins = new Float32Array(640); this.bi = 0; this.post = 0;
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.len != null) this.len = d.len;
      if (d.fb != null) this.fb = d.fb;
      if (d.age != null) this.age = d.age;
      if (d.heads) this.heads = d.heads;
      if (d.splice) { this.buf.fill(0); this.bins.fill(0); this.wear = 0; this.lp = 0; this.hp = 0; this.hpx = 0; }
    };
  }
  read(d) {
    const N = this.N;
    let p = this.w - d; while (p < 0) p += N;
    const i = p | 0, f = p - i, a = this.buf[i], b = this.buf[i + 1 === N ? 0 : i + 1];
    return a + (b - a) * f;
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0], L = out[0], R = out[1] || out[0], n = L.length, sr = sampleRate;
    const kLen = 1 / (0.25 * sr), kWear = 1 / (15 * sr), kG = 1 / (0.01 * sr);
    const nOn = this.heads.reduce((s, h) => s + (h.on ? 1 : 0), 0);
    const headScale = 1 / Math.max(1, Math.sqrt(nOn)), fbScale = this.fb * headScale; // more heads, each a little quieter
    for (let s = 0; s < n; s++) {
      let x = 0;
      if (inp && inp.length) { for (let c = 0; c < inp.length; c++) x += inp[c][s]; x /= inp.length; }
      this.lenS += (this.len - this.lenS) * kLen;
      // wear creeps back to the Age setting after a splice
      this.wear += (this.age - this.wear) * (this.wear < this.age ? kWear : kWear * 20);
      const wr = this.wear;
      // wow (slow), flutter (fast) and a wandering drift, all deeper on old tape
      this.ph1 += 0.55 / sr; if (this.ph1 > 1) this.ph1 -= 1;
      this.ph2 += 6.3 / sr; if (this.ph2 > 1) this.ph2 -= 1;
      if (--this.driftT <= 0) { this.driftT = sr * 0.3; this.driftTo = Math.random() * 2 - 1; }
      this.drift += ((this.driftTo || 0) - this.drift) * (1 / (0.4 * sr));
      const wow = (Math.sin(this.ph1 * 6.2832) * 0.6 + this.drift * 0.4) * (0.0004 + wr * 0.0035) + Math.sin(this.ph2 * 6.2832) * (0.00004 + wr * 0.00025);
      // dropouts: the oxide thins for a moment
      if (this.dropLeft > 0) { if (--this.dropLeft === 0) this.dropT = 1; }
      else if (Math.random() < (wr * wr * 4) / sr) { this.dropT = 0.15 + Math.random() * 0.45; this.dropLeft = Math.round(sr * (0.01 + Math.random() * 0.05)); }
      this.drop += (this.dropT - this.drop) * (1 / (0.004 * sr));
      let wl = 0, wrr = 0, fbs = 0;
      for (let h = 0; h < 4; h++) {
        const hd = this.heads[h], t = hd.on ? 1 : 0;
        this.hg[h] += (t - this.hg[h]) * kG;
        if (this.hg[h] < 1e-4) continue;
        const d = Math.min(this.N - 4, Math.max(2, (hd.pos * this.lenS + wow) * sr));
        const y = this.read(d) * this.hg[h] * this.drop;
        wl += y * this.PAN[h][0]; wrr += y * this.PAN[h][1]; fbs += y;
        const a = Math.abs(y); if (a > this.hl[h]) this.hl[h] = a;
      }
      // the way back to the record head: tape losses, darker as it ages, and soft saturation
      const cut = 12000 * Math.pow(0.2, wr), a1 = 1 - Math.exp((-6.2832 * cut) / sr);
      let f = fbs * fbScale;
      this.lp += (f - this.lp) * a1; f = this.lp;
      const ah = Math.exp((-6.2832 * 90) / sr); const hpOut = ah * (this.hp + f - this.hpx); this.hpx = f; this.hp = hpOut; f = hpOut;
      f = 1.5 * Math.tanh(f / 1.5);
      // hiss rides on what is played, never on silence
      const ax = Math.abs(x); this.env = ax > this.env ? ax : this.env * (1 - 1 / (1.5 * sr));
      const hiss = (Math.random() * 2 - 1) * wr * 0.004 * Math.min(1, this.env * 8);
      const wv = x + f + hiss;
      this.buf[this.w] = wv; this.w = this.w + 1 === this.N ? 0 : this.w + 1;
      L[s] = wl * headScale; R[s] = wrr * headScale;
      const aw = Math.abs(wv); if (aw > this.binPk) this.binPk = aw;
      if (++this.binN >= this.binLen) {
        this.bi = (this.bi + 1) % this.bins.length; this.bins[this.bi] = this.binPk; this.binN = 0; this.binPk = 0;
        if (++this.post >= 8) {
          this.post = 0;
          this.port.postMessage({ bins: this.bins.slice(), bi: this.bi, len: this.lenS, wear: wr, hl: Array.from(this.hl) });
          this.hl.fill(0);
        }
      }
    }
    return true;
  }
}
registerProcessor("pb-tapeloop", TapeLoop);
