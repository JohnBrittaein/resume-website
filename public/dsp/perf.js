// Patchy Lab's performance meter, on the audio thread. The browser renders audio in 128-frame blocks, k at a
// time per call from the sound card (k comes from the page: the call's size over 128), one straight after
// another; the gap between two blocks of the same call is the time the whole patch took to render one block.
// Only a millisecond clock is available here, so the gaps are counted in a histogram and averaged over half a
// second (the rounding evens out): of q gaps, the q/k largest are the waits between calls, the rest are renders.
// Posts every half second: render (mean ms per block, or -1 when k is 1), q (blocks), span (wall ms), budget (ms).
class Perf extends AudioWorkletProcessor {
  constructor() {
    super();
    this.budget = (128 / sampleRate) * 1000;
    this.k = 2; this.hist = new Int32Array(64);
    this.last = Date.now(); this.t0 = this.last; this.q = 0;
    this.port.onmessage = (e) => { if (e.data.k) this.k = Math.max(1, Math.round(e.data.k)); };
  }
  process() {
    const t = Date.now(), d = t - this.last;
    this.last = t; this.q++; this.hist[Math.min(63, d)]++;
    if (t - this.t0 >= 500) {
      let render = -1;
      if (this.k > 1) {
        let skip = Math.round(this.q / this.k), sum = 0, n = 0;
        for (let i = 63; i >= 0; i--) { let c = this.hist[i]; const s = Math.min(skip, c); skip -= s; c -= s; sum += c * i; n += c; }
        render = n ? sum / n : -1;
      }
      this.port.postMessage({ render, q: this.q, span: t - this.t0, budget: this.budget });
      this.t0 = t; this.q = 0; this.hist.fill(0);
    }
    return true;
  }
}
registerProcessor("pb-perf", Perf);
