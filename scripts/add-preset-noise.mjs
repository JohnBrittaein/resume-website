// Add a noise layer and a spectrogram to synth presets, measured from the original samples.
// The partials (from the Python analyzer) are kept as they are.
//
//   node scripts/add-preset-noise.mjs public/synth/presets/cello.bin cello.wav [more pairs...]
//
// Samples must be WAV (16-bit PCM or 32-bit float); convert others first, e.g.
//   afconvert -f WAVE -d LEF32 "Cello.mp3" cello.wav
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
for (const f of ["analyze.js", "codec.js"]) vm.runInThisContext(fs.readFileSync(path.join(here, "../public/synth", f), "utf8"));
const { analyze } = globalThis.AdditiveAnalyzer;
const { encode, decode } = globalThis.AdditiveCodec;

function readWav(file) {
  const b = fs.readFileSync(file);
  let o = 12, sr = 0, ch = 1, fmt = 1, bits = 16, data = null;
  while (o < b.length - 8) {
    const id = b.toString("ascii", o, o + 4), len = b.readUInt32LE(o + 4);
    if (id === "fmt ") { fmt = b.readUInt16LE(o + 8); ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
    if (id === "data") data = b.subarray(o + 8, o + 8 + len);
    o += 8 + len + (len % 2);
  }
  const bytes = bits / 8, n = data.length / bytes / ch, y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) {
      const at = (i * ch + c) * bytes;
      s += fmt === 3 ? data.readFloatLE(at) : data.readInt16LE(at) / 32768;
    }
    y[i] = s / ch;
  }
  return { y, sr };
}

const args = process.argv.slice(2);
for (let i = 0; i + 1 < args.length; i += 2) {
  const [presetPath, wavPath] = [args[i], args[i + 1]];
  const buf = fs.readFileSync(presetPath);
  const inst = decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const z = inst.zones[0];
  const { y, sr } = readWav(wavPath);
  const r = analyze(y, sr);
  // line the noise rows up with the preset's rows
  const bands = r.noiseBands, noise = new Float32Array(z.rows * bands);
  for (let row = 0; row < z.rows; row++) {
    const src = Math.min(r.rows - 1, Math.round((row * r.rows) / z.rows));
    noise.set(r.noise.subarray(src * bands, (src + 1) * bands), row * bands);
  }
  Object.assign(z, { noise, noiseBands: bands, noiseEdges: r.noiseEdges, spec: r.spec, name: z.name || inst.name });
  const out = Buffer.from(encode({ name: inst.name, zones: [z] }));
  fs.writeFileSync(presetPath, out);
  console.log(`${path.basename(presetPath)}: rows ${z.rows} (analysis ${r.rows}), ${(out.length / 1024).toFixed(0)} KB`);
}
