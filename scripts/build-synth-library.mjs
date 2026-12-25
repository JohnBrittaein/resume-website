// Build a multi-sample synth preset from a folder of labeled samples.
// Each file is analyzed (public/synth/analyze.js); takes whose measured pitch is more than a
// semitone from the note in the file name are dropped, and the longest take per note is kept.
//
//   node scripts/build-synth-library.mjs public/synth/presets/armonica.bin "Armonica" samples/*.wav
//
// File names may contain the note, e.g. WineGlass_D5_Norm_01.wav or Otamatone_Straight_F4_p12.wav;
// takes without one are used at their measured pitch. Env: MAX_SECONDS (default 4), FULL_SPEC=1.
// WAV only (16/24-bit PCM or 32-bit float). Takes are cut to MAX_SECONDS (default 4) with a short fade.
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
for (const f of ["analyze.js", "codec.js"]) vm.runInThisContext(fs.readFileSync(path.join(here, "../public/synth", f), "utf8"));
const { analyze } = globalThis.AdditiveAnalyzer;
const { encode } = globalThis.AdditiveCodec;
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function readWav(file) {
  const b = fs.readFileSync(file);
  let o = 12, sr = 0, ch = 1, fmt = 1, bits = 16, data = null;
  while (o < b.length - 8) {
    const id = b.toString("ascii", o, o + 4), len = b.readUInt32LE(o + 4);
    if (id === "fmt ") { fmt = b.readUInt16LE(o + 8); ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); if (fmt === 0xfffe) fmt = b.readUInt16LE(o + 32); }
    if (id === "data") data = b.subarray(o + 8, o + 8 + len);
    o += 8 + len + (len % 2);
  }
  const bytes = bits / 8, n = Math.floor(data.length / bytes / ch);
  const read = (at) => (fmt === 3 ? (bits === 64 ? data.readDoubleLE(at) : data.readFloatLE(at)) : bits === 24 ? data.readIntLE(at, 3) / 8388608 : bits === 32 ? data.readInt32LE(at) / 2147483648 : data.readInt16LE(at) / 32768);
  const L = new Float32Array(n), R = ch > 1 ? new Float32Array(n) : null;
  for (let i = 0; i < n; i++) { L[i] = read(i * ch * bytes); if (R) R[i] = read((i * ch + 1) * bytes); }
  return { y: L, right: R, sr };
}

const labelOf = (file) => {
  const m = path.basename(file).match(/_([A-G]#?)(-?\d)(?=[_.])/);
  return m ? (Number(m[2]) + 1) * 12 + NAMES.indexOf(m[1]) : null;
};

// Small spectrogram for multi-sample presets (keeps the file size down).
function shrinkSpec(s, cols = 200, rows = 96) {
  if (s.cols <= cols && s.rows <= rows) return s;
  const c2 = Math.min(cols, s.cols), r2 = Math.min(rows, s.rows), data = new Uint8Array(c2 * r2);
  for (let c = 0; c < c2; c++) for (let r = 0; r < r2; r++) {
    let m = 0;
    for (let cc = Math.floor((c * s.cols) / c2); cc < Math.floor(((c + 1) * s.cols) / c2); cc++)
      for (let rr = Math.floor((r * s.rows) / r2); rr < Math.floor(((r + 1) * s.rows) / r2); rr++) m = Math.max(m, s.data[cc * s.rows + rr]);
    data[c * r2 + r] = m;
  }
  return { ...s, cols: c2, rows: r2, data };
}

// Cut a zone to maxRows, fading the last 40 rows; loops past the cut are pulled inside it.
function cap(z, maxRows) {
  if (z.rows <= maxRows) return z;
  const P = z.partials, B = z.residBands, fade = 40;
  const amps = z.amps.slice(0, maxRows * P), ratios = z.ratios.slice(0, maxRows * P);
  const resid = z.resid.slice(0, maxRows * B), pnoise = z.pnoise.slice(0, maxRows * P);
  const st = z.stereo ? { ...z.stereo, side: z.stereo.side.slice(0, maxRows * B), sidePnoise: z.stereo.sidePnoise.slice(0, maxRows * P) } : null;
  for (let r = maxRows - fade; r < maxRows; r++) {
    const g = (maxRows - r) / fade;
    for (let k = 0; k < P; k++) { amps[r * P + k] *= g; pnoise[r * P + k] *= g; if (st) st.sidePnoise[r * P + k] *= g; }
    for (let k = 0; k < B; k++) { resid[r * B + k] *= g; if (st) st.side[r * B + k] *= g; }
  }
  let loop = z.loop;
  if (loop && loop[1] >= maxRows - fade) loop = loop[0] < maxRows - fade - 30 ? [loop[0], maxRows - fade - 1] : null;
  const spec = { ...z.spec, seconds: z.spec.seconds };
  return { ...z, rows: maxRows, amps, ratios, resid, pnoise, stereo: st, loop, spec };
}

const [out, name, ...files] = process.argv.slice(2);
const maxRows = Math.round(Number(process.env.MAX_SECONDS || 4) * 100);
const byNote = new Map();
for (const file of files) {
  const label = labelOf(file);
  const { y, right, sr } = readWav(file);
  let z;
  try { z = analyze(y, sr, undefined, right); } catch (err) { console.log(`skip (${err.message}): ${path.basename(file)}`); continue; }
  const cents = label === null ? 0 : 1200 * Math.log2(z.f0 / (440 * Math.pow(2, (label - 69) / 12)));
  if (Math.abs(cents) > 100) { console.log(`skip (measured ${z.f0.toFixed(1)} Hz, ${cents.toFixed(0)} cents from its label): ${path.basename(file)}`); continue; }
  delete z.diag;
  delete z.residual;
  z.name = path.basename(file, path.extname(file));
  if (!process.env.FULL_SPEC) z.spec = shrinkSpec(z.spec);
  const full = z.rows;
  const key = label === null ? z.root : label;
  if (!byNote.has(key)) byNote.set(key, []);
  byNote.get(key).push({ ...cap(z, maxRows), full });
}
// longest takes first, up to MAX_TAKES per note (alternate takes become round robins or velocity layers)
const maxTakes = Number(process.env.MAX_TAKES || 1);
const zones = [...byNote.entries()].sort((a, b) => a[0] - b[0]).flatMap(([note, list]) => list.sort((a, b) => b.full - a.full).slice(0, maxTakes).map(({ full, ...z }) => ({ ...z, root: note })));
const buf = Buffer.from(encode({ name, zones }));
fs.writeFileSync(out, buf);
console.log(`${name}: ${zones.length} takes (${zones.map((z) => NAMES[z.root % 12] + (Math.floor(z.root / 12) - 1)).join(" ")}), ${(buf.length / 1024).toFixed(0)} KB`);
