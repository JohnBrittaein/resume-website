// Instrument files for the browser synth.
//   ADD1: one zone (written by scripts/convert-additive-presets.py from the Python .npz files)
//   ADD2: any number of zones, optional noise layer and spectrogram (presets and exports)
// Layout: magic, uint32 header length, JSON header (padded to 4 bytes), then the arrays.
// amps: uint8, amp = (q / 255)^3   ratios: int16, ratio = k + q / 1000   noise: uint8, (q / 255)^3 * max
(function (root) {
  "use strict";
  const te = new TextEncoder(), td = new TextDecoder();

  function decode(buf) {
    const magic = td.decode(new Uint8Array(buf, 0, 4));
    const hlen = new DataView(buf).getUint32(4, true);
    const head = JSON.parse(td.decode(new Uint8Array(buf, 8, hlen)));
    if (magic === "ADD1") {
      const n = head.rows * head.partials;
      const off = 8 + hlen;
      const zone = { ...head, amps: amps(new Uint8Array(buf, off, n)), ratios: ratios(new Int16Array(buf.slice(off + n + (n % 2), off + n + (n % 2) + n * 2)), head.partials) };
      return { name: head.name, zones: [zone] };
    }
    if (magic !== "ADD2") throw new Error("Not an instrument file.");
    const body = 8 + hlen;
    const zones = head.zones.map((m) => {
      const n = m.rows * m.partials;
      const z = { ...m };
      z.amps = amps(new Uint8Array(buf, body + m.amps, n));
      z.ratios = ratios(new Int16Array(buf.slice(body + m.ratios, body + m.ratios + n * 2)), m.partials);
      if (m.noise) {
        const q = new Uint8Array(buf, body + m.noise.off, m.rows * m.noise.bands);
        z.noise = new Float32Array(q.length);
        for (let i = 0; i < q.length; i++) { const a = q[i] / 255; z.noise[i] = a * a * a * m.noise.max; }
        z.noiseBands = m.noise.bands;
        z.noiseEdges = m.noise.edges;
      }
      if (m.spec) z.spec = { ...m.spec, data: new Uint8Array(buf.slice(body + m.spec.off, body + m.spec.off + m.spec.cols * m.spec.rows)) };
      return z;
    });
    return { name: head.name, zones };
  }
  function amps(q) {
    const out = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) { const a = q[i] / 255; out[i] = a * a * a; }
    return out;
  }
  function ratios(q, P) {
    const out = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) out[i] = (i % P) + 1 + q[i] / 1000;
    return out;
  }

  function encode(inst) {
    const parts = [];
    let off = 0;
    const push = (typed) => {
      const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
      const at = off;
      parts.push([at, bytes]);
      off = (off + bytes.length + 3) & ~3;
      return at;
    };
    const zones = inst.zones.map((z) => {
      const P = z.partials, n = z.rows * P;
      const qa = new Uint8Array(n), qr = new Int16Array(n);
      for (let i = 0; i < n; i++) {
        qa[i] = Math.round(Math.cbrt(Math.min(1, Math.max(0, z.amps[i]))) * 255);
        qr[i] = Math.max(-32768, Math.min(32767, Math.round((z.ratios[i] - ((i % P) + 1)) * 1000)));
      }
      const m = { name: z.name, f0: z.f0, root: z.root, gain: z.gain, loop: z.loop, rows: z.rows, partials: P, rowMs: z.rowMs, B: z.B || 0 };
      m.amps = push(qa);
      m.ratios = push(qr);
      if (z.noise) {
        let max = 0;
        for (const v of z.noise) if (v > max) max = v;
        const qn = new Uint8Array(z.noise.length);
        for (let i = 0; i < qn.length; i++) qn[i] = max > 0 ? Math.round(Math.cbrt(z.noise[i] / max) * 255) : 0;
        m.noise = { bands: z.noiseBands, edges: z.noiseEdges, max, off: push(qn) };
      }
      if (z.spec) {
        const { data, ...rest } = z.spec;
        m.spec = { ...rest, off: push(data) };
      }
      return m;
    });
    let hb = te.encode(JSON.stringify({ format: 2, name: inst.name || "Instrument", zones }));
    const pad = (4 - ((8 + hb.length) % 4)) % 4;
    const head = new Uint8Array(hb.length + pad).fill(32);
    head.set(hb);
    const out = new Uint8Array(8 + head.length + off);
    out.set(te.encode("ADD2"), 0);
    new DataView(out.buffer).setUint32(4, head.length, true);
    out.set(head, 8);
    for (const [at, bytes] of parts) out.set(bytes, 8 + head.length + at);
    return out.buffer;
  }

  root.AdditiveCodec = { encode, decode };
})(typeof self !== "undefined" ? self : globalThis);
