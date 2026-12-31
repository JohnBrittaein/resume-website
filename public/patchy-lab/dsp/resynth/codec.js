// Instrument files for the browser synth.
//   ADD1: one zone (written by scripts/convert-additive-presets.py from the Python .npz files)
//   ADD2: any number of zones, optional noise layer and spectrogram (presets and exports)
//   ADD3: the app's own, the same but for the tables, which are floats as they were (dsp/modules/resynth/file.h)
// Layout: magic, uint32 header length, JSON header (padded to 4 bytes), then the arrays.
// amps: uint8, amp = (q / 255)^3   ratios: int16, ratio = k + q / 1000
// noise, resid, pnoise: uint8, (q / 255)^3 * max   transient: int16, q / 32767 * max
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
    const exact = magic === "ADD3", whole = (off, n) => new Float32Array(buf.slice(body + off, body + off + n * 4)), levels = (t, n) => (exact ? whole(t.off, n) : cubed(new Uint8Array(buf, body + t.off, n), t.max));
    if (magic !== "ADD2" && !exact) throw new Error("Not an instrument file.");
    const body = 8 + hlen, clip = (t) => (exact ? whole(t.off, t.length) : Float32Array.from(new Int16Array(buf.slice(body + t.off, body + t.off + t.length * 2)), (v) => (v / 32767) * t.max));
    const zones = head.zones.map((m) => {
      const n = m.rows * m.partials;
      const z = { ...m };
      z.amps = exact ? whole(m.amps, n) : amps(new Uint8Array(buf, body + m.amps, n));
      z.ratios = exact ? whole(m.ratios, n) : ratios(new Int16Array(buf.slice(body + m.ratios, body + m.ratios + n * 2)), m.partials);
      if (m.noise) {
        z.noise = levels(m.noise, m.rows * m.noise.bands);
        z.noiseBands = m.noise.bands;
        z.noiseEdges = m.noise.edges;
      }
      if (m.spec) z.spec = { ...m.spec, data: new Uint8Array(buf.slice(body + m.spec.off, body + m.spec.off + m.spec.cols * m.spec.rows)) };
      if (m.resid) {
        z.resid = levels(m.resid, m.rows * m.resid.bands);
        z.residBands = m.resid.bands;
        z.residEdges = m.resid.edges;
      }
      if (m.pnoise) z.pnoise = levels(m.pnoise, m.rows * m.partials);
      if (m.pspread) z.pspread = Float32Array.from(m.pspread);
      if (m.align) z.align = m.align;
      if (m.pulse) z.pulse = m.pulse;
      if (m.extraSlots) z.extraSlots = m.extraSlots;
      if (m.lockRatios) z.lockRatios = m.lockRatios;
      if (m.stereo) {
        const st = m.stereo;
        z.stereo = {
          c: st.c,
          spread: !!st.spread,
          side: levels(st.side, m.rows * m.resid.bands),
          sidePnoise: levels(st.sidePnoise, m.rows * m.partials),
          sideTransient: null,
        };
        if (st.sideTransient) {
          z.stereo.sideTransient = { data: clip(st.sideTransient), sr: st.sideTransient.sr };
        }
      }
      if (m.transient) {
        z.transient = { data: clip(m.transient), sr: m.transient.sr };
      }
      return z;
    });
    return { name: head.name, zones };
  }
  function cubed(q, max) {
    const out = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) { const a = q[i] / 255; out[i] = a * a * a * max; }
    return out;
  }
  const qcubed = (v) => {
    let max = 0;
    for (const x of v) if (x > max) max = x;
    const q = new Uint8Array(v.length);
    for (let i = 0; i < q.length; i++) q[i] = max > 0 ? Math.round(Math.cbrt(Math.max(0, v[i]) / max) * 255) : 0;
    return { q, max };
  };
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

  function encode(inst, exact = false) {
    const floats = (x, off) => (exact ? push(Float32Array.from(x)) : off()), few = (x, digits) => (exact ? +x : +(+x).toFixed(digits)), parts = [];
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
      const m = { name: z.name, f0: z.f0, root: z.root, gain: z.gain, loop: z.loop, rows: z.rows, partials: P, rowMs: z.rowMs, B: z.B || 0, model: z.model || 1, harmonic: z.harmonic !== false, level: z.level };
      m.amps = floats(z.amps, () => push(qa));
      m.ratios = floats(z.ratios, () => push(qr));
      if (z.noise) {
        let max = 0;
        for (const v of z.noise) if (v > max) max = v;
        const qn = new Uint8Array(z.noise.length);
        for (let i = 0; i < qn.length; i++) qn[i] = max > 0 ? Math.round(Math.cbrt(z.noise[i] / max) * 255) : 0;
        m.noise = { bands: z.noiseBands, edges: z.noiseEdges, max, off: floats(z.noise, () => push(qn)) };
      }
      if (z.spec) {
        const { data, ...rest } = z.spec;
        m.spec = { ...rest, off: push(data) };
      }
      if (z.resid) {
        const { q, max } = qcubed(z.resid);
        m.resid = { bands: z.residBands, edges: z.residEdges, max, off: floats(z.resid, () => push(q)) };
      }
      if (z.pnoise) {
        const { q, max } = qcubed(z.pnoise);
        m.pnoise = { max, off: floats(z.pnoise, () => push(q)) };
      }
      if (z.pspread) m.pspread = Array.from(z.pspread, (v) => few(v, 4));
      if (z.align) m.align = { rel: z.align.rel.map((v) => (v === null ? null : few(v, 4))), ratio: z.align.ratio.map((v) => few(v, 5)) };
      if (z.pulse) m.pulse = z.pulse;
      if (z.extraSlots && z.extraSlots.length) m.extraSlots = Array.from(z.extraSlots);
      if (z.lockRatios) m.lockRatios = Array.from(z.lockRatios);
      if (z.stereo) {
        const st = z.stereo, a = qcubed(st.side), b = qcubed(st.sidePnoise);
        m.stereo = { c: Array.from(st.c), spread: !!st.spread, side: { max: a.max, off: floats(st.side, () => push(a.q)) }, sidePnoise: { max: b.max, off: floats(st.sidePnoise, () => push(b.q)) } };
        if (st.sideTransient) {
          const d = st.sideTransient.data;
          let max = 0;
          for (const x of d) max = Math.max(max, Math.abs(x));
          const q = new Int16Array(d.length);
          for (let i = 0; i < d.length; i++) q[i] = max > 0 ? Math.round((d[i] / max) * 32767) : 0;
          m.stereo.sideTransient = { sr: st.sideTransient.sr, length: d.length, max, off: floats(d, () => push(q)) };
        }
      }
      if (z.transient) {
        const d = z.transient.data;
        let max = 0;
        for (const x of d) max = Math.max(max, Math.abs(x));
        const q = new Int16Array(d.length);
        for (let i = 0; i < d.length; i++) q[i] = max > 0 ? Math.round((d[i] / max) * 32767) : 0;
        m.transient = { sr: z.transient.sr, length: d.length, max, off: floats(d, () => push(q)) };
      }
      return m;
    });
    let hb = te.encode(JSON.stringify({ format: 2, name: inst.name || "Instrument", zones }));
    const pad = (4 - ((8 + hb.length) % 4)) % 4;
    const head = new Uint8Array(hb.length + pad).fill(32);
    head.set(hb);
    const out = new Uint8Array(8 + head.length + off);
    out.set(te.encode(exact ? "ADD3" : "ADD2"), 0);
    new DataView(out.buffer).setUint32(4, head.length, true);
    out.set(head, 8);
    for (const [at, bytes] of parts) out.set(bytes, 8 + head.length + at);
    return out.buffer;
  }

  root.AdditiveCodec = { encode, decode };
})(typeof self !== "undefined" ? self : globalThis);
