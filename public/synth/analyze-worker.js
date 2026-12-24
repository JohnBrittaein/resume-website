// Runs the additive analyzer off the main thread so the page stays responsive.
importScripts("analyze.js");

self.onmessage = (e) => {
  const { samples, sr } = e.data;
  try {
    const r = self.AdditiveAnalyzer.analyze(samples, sr, (msg) => self.postMessage({ type: "progress", msg }));
    delete r.diag;
    self.postMessage({ type: "done", result: r }, [r.amps.buffer, r.ratios.buffer]);
  } catch (err) {
    self.postMessage({ type: "error", msg: err.message || String(err) });
  }
};
