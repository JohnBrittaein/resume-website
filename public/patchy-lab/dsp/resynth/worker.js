// What Resynth's window in a browser leaves to another thread: taking recordings apart (analyze.js), the website's instrument
// files (codec.js), and looking through a recording (find.js). A question is { id, what, … }, the answer { id, result }, or
// { id, error: a short message }; meanwhile { id, progress: what is being done }.
importScripts(...["analyze.js", "codec.js", "find.js"].map((f) => f + self.location.search));

const parts = (z) => [z.amps, z.ratios, z.noise, z.resid, z.pnoise, z.transient && z.transient.data, z.spec && z.spec.data, z.stereo && z.stereo.side, z.stereo && z.stereo.sidePnoise, z.stereo && z.stereo.sideTransient && z.stereo.sideTransient.data].filter(Boolean).map((a) => a.buffer);
const instrument = (bytes) => { const i = AdditiveCodec.decode(bytes); return [i, i.zones.flatMap(parts)]; };
const DO = {
  analyze({ left, right, rate }, tell) { const z = AdditiveAnalyzer.analyze(left, rate, tell, right); delete z.diag; delete z.residual; return [z, parts(z)]; },
  async preset({ url }) { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return instrument(await r.arrayBuffer()); },
  read: ({ bytes }) => instrument(bytes), write({ it, exact }) { const b = AdditiveCodec.encode(it, exact); return [b, [b]]; },
  // where the sound is, the notes, and an outline: the lowest and the highest sample in each of 1200 columns, from -127 to 127
  look({ mono, rate }) {
    const n = mono.length, wave = []; for (let c = 0; c < 1200; c++) { const a = Math.floor((c * n) / 1200), b = Math.max(a + 1, Math.floor(((c + 1) * n) / 1200)); let lo = 0, hi = 0; for (let i = a; i < b; i++) { if (mono[i] < lo) lo = mono[i]; if (mono[i] > hi) hi = mono[i]; } wave.push(Math.round(127 * Math.max(-1, lo)), Math.round(127 * Math.min(1, hi))); }
    const [from, to] = autoTrim(mono, rate); return [{ frames: n, from, to, notes: findNotes(mono, rate), wave }, []];
  },
};
self.onmessage = async ({ data: { id, what, ...q } }) => { try { const [result, give] = await DO[what](q, (progress) => self.postMessage({ id, progress })); self.postMessage({ id, result }, give); } catch (e) { self.postMessage({ id, error: e.message || String(e) }); } };
