// Patchy Lab's performance meter, on the audio thread. pb-first is the first input of pb-last, and all that is heard goes
// through its second; a browser works out a node's inputs in their order, so the time between the two is what the whole
// patch took. There is only a clock of whole milliseconds here. A block often takes less, but then the clock moves on
// between the two as often as that share of a millisecond says: over a second the mean is right within a few percent of a
// block (checked against a clock of microseconds, in Chromium and Firefox, at 48 and 192 kHz).
// Posts every second: load (the share of the time there is), q (blocks), span (wall ms), budget (ms for a block).
let began = 0;
registerProcessor("pb-first", class extends AudioWorkletProcessor { process() { began = Date.now(); return true; } });
registerProcessor("pb-last", class extends AudioWorkletProcessor {
  constructor() { super(); this.budget = 128000 / sampleRate; this.from = Date.now(); this.took = 0; this.q = 0; }
  process([, sound], [out]) {
    const now = Date.now(); this.took += Math.max(0, now - began); this.q++;
    if (now - this.from >= 1000) { this.port.postMessage({ load: this.took / this.q / this.budget, q: this.q, span: now - this.from, budget: this.budget }); this.from = now; this.took = this.q = 0; }
    if (sound.length) for (let c = 0; c < out.length; c++) out[c].set(sound[c] || sound[0]);
    return true;
  }
});
