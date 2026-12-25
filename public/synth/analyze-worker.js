// Background work for the synth page: analysis, and reading/writing instrument files.
importScripts("analyze.js", "codec.js");

const arraysOf = (zones) => zones.flatMap((z) => [z.amps, z.ratios, z.noise, z.resid, z.pnoise, z.transient && z.transient.data, z.spec && z.spec.data,
  z.stereo && z.stereo.side, z.stereo && z.stereo.sidePnoise, z.stereo && z.stereo.sideTransient && z.stereo.sideTransient.data].filter(Boolean).map((a) => a.buffer));

self.onmessage = async (e) => {
  const { id, op } = e.data;
  try {
    if (op === "analyze") {
      const r = self.AdditiveAnalyzer.analyze(e.data.samples, e.data.sr, (msg) => self.postMessage({ id, progress: msg }), e.data.right || null);
      delete r.diag;
      delete r.residual;
      self.postMessage({ id, result: r }, arraysOf([r]));
    } else if (op === "decode") {
      const inst = self.AdditiveCodec.decode(e.data.buffer);
      self.postMessage({ id, result: inst }, arraysOf(inst.zones));
    } else if (op === "fetch") {
      const res = await fetch(e.data.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const inst = self.AdditiveCodec.decode(await res.arrayBuffer());
      self.postMessage({ id, result: inst }, arraysOf(inst.zones));
    } else if (op === "encode") {
      const buf = self.AdditiveCodec.encode(e.data.inst);
      self.postMessage({ id, result: buf }, [buf]);
    }
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
