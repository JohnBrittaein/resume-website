// Additive analyzer: a JavaScript port of analyzer/analyze.py + instrument.py from
// John Brittain's MUS 4460 final project. Turns a recorded note into 64 partials
// (amplitude and frequency ratio every 10 ms), ready for the sine-bank synth.
//
// Differences from the Python: pitch comes from YIN (pYIN's deterministic core)
// instead of librosa.pyin; everything after that follows the original step by step.
// Runs in a Web Worker (analyze-worker.js) and in Node for testing.
(function (root) {
  "use strict";

  const N_FFT = 4096;
  const HOP = 512;
  const BINS = N_FFT / 2 + 1;
  const SEARCH_TOL = 0.03;
  const MAX_HALF_WIDTH = 0.4;
  const HANN_POWER = 2 / 3;
  const EDGE_FRAMES = N_FFT / (2 * HOP);
  const PARTIALS = 64;
  const ROW_MS = 10;
  const MAX_FREQ = 18000;
  const ATTACK_MS = 50;
  const FLOOR_DB = 40;
  const TRIM_DB = 40;
  const MAX_SECONDS = 15;

  // ---------- small numeric helpers ----------
  const median = (arr) => {
    const a = Float64Array.from(arr).sort();
    if (!a.length) return NaN;
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : 0.5 * (a[m - 1] + a[m]);
  };
  function medfilt(x, k = 5) {
    // scipy.signal.medfilt: zero-padded edges
    const h = k >> 1, out = new Float64Array(x.length), win = new Float64Array(k);
    for (let i = 0; i < x.length; i++) {
      for (let j = -h; j <= h; j++) { const n = i + j; win[j + h] = n < 0 || n >= x.length ? 0 : x[n]; }
      out[i] = median(win);
    }
    return out;
  }
  function polyfit1(x, y) {
    const n = x.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; sxx += x[i] * x[i]; sxy += x[i] * y[i]; }
    const d = n * sxx - sx * sx;
    if (!d) return [0, sy / n];
    const slope = (n * sxy - sx * sy) / d;
    return [slope, (sy - slope * sx) / n];
  }
  const sinc = (p) => (p === 0 ? 1 : Math.sin(Math.PI * p) / (Math.PI * p));

  // In-place iterative radix-2 complex FFT.
  function makeFFT(n) {
    const levels = Math.log2(n) | 0;
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) rev[i] = (rev[i >> 1] >> 1) | ((i & 1) << (levels - 1));
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
    return function fft(re, im) {
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
      }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1, step = n / size;
        for (let i = 0; i < n; i += size) {
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const a = i + j, b = a + half;
            const tr = re[b] * cos[k] + im[b] * sin[k];
            const ti = -re[b] * sin[k] + im[b] * cos[k];
            re[b] = re[a] - tr; im[b] = im[a] - ti;
            re[a] += tr; im[a] += ti;
          }
        }
      }
    };
  }

  // ---------- 1. load ----------
  // librosa.effects.trim(top_db=40), leading edge only (frame 2048, hop 512).
  function trimLeading(y) {
    const L = 2048, H = 512;
    const n = 1 + Math.floor(y.length / H);
    const rms = new Float64Array(n);
    let max = 0;
    for (let f = 0; f < n; f++) {
      const c = f * H; let s = 0;
      for (let i = c - L / 2; i < c + L / 2; i++) { const v = i >= 0 && i < y.length ? y[i] : 0; s += v * v; }
      rms[f] = Math.sqrt(s / L);
      if (rms[f] > max) max = rms[f];
    }
    const thresh = max * Math.pow(10, -TRIM_DB / 20);
    let first = 0;
    while (first < n && rms[first] <= thresh) first++;
    return first >= n ? y : y.subarray(Math.min(first * H, y.length - 1));
  }

  // ---------- 3. STFT ----------
  // Hann (periodic), n_fft 4096, hop 512, centred with zero padding; scaled so a sine of
  // amplitude A peaks at ~A. Returns mag as frames x bins (Float32Array, row per frame).
  function stft(y) {
    let x = y;
    if (x.length < N_FFT) { x = new Float32Array(N_FFT); x.set(y); }
    const frames = 1 + Math.floor(x.length / HOP);
    const win = new Float64Array(N_FFT);
    let wsum = 0;
    for (let i = 0; i < N_FFT; i++) { win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT); wsum += win[i]; }
    const scale = 2 / wsum;
    const fft = makeFFT(N_FFT);
    const re = new Float64Array(N_FFT), im = new Float64Array(N_FFT);
    const mag = new Float32Array(frames * BINS);
    for (let f = 0; f < frames; f++) {
      const start = f * HOP - N_FFT / 2;
      for (let i = 0; i < N_FFT; i++) { const n = start + i; re[i] = n >= 0 && n < x.length ? x[n] * win[i] : 0; im[i] = 0; }
      fft(re, im);
      const o = f * BINS;
      for (let b = 0; b < BINS; b++) mag[o + b] = Math.hypot(re[b], im[b]) * scale;
    }
    return { mag, frames, length: x.length };
  }

  // ---------- 2. fundamental (YIN) ----------
  // YIN per STFT frame (frame 4096, centred), using an FFT autocorrelation for the
  // difference function. Then the same clean-up as estimate_pitch(): median of voiced
  // frames, drop octave jumps, fill gaps, 5-point median filter.
  function estimatePitch(y, sr, frames, audible) {
    const W = N_FFT;
    const fmin = 32.70, fmax = 2093.0;
    const tauMin = Math.max(2, Math.floor(sr / fmax)), tauMax = Math.min(W / 2, Math.ceil(sr / fmin));
    const M = 2 * W;
    const fft = makeFFT(M);
    const re = new Float64Array(M), im = new Float64Array(M);
    const re2 = new Float64Array(M), im2 = new Float64Array(M);
    const raw = new Float64Array(frames).fill(NaN);
    const voiced = new Uint8Array(frames);
    const seg = new Float64Array(W);
    const d = new Float64Array(tauMax + 1), cm = new Float64Array(tauMax + 1);
    const cum = new Float64Array(W + 1);
    for (let f = 0; f < frames; f++) {
      if (!audible[f]) continue;
      const start = f * HOP - W / 2;
      for (let i = 0; i < W; i++) { const n = start + i; seg[i] = n >= 0 && n < y.length ? y[n] : 0; }
      // d(tau) = sum_{j<Wd} (x_j - x_{j+tau})^2 = e1 + e2(tau) - 2 c(tau), where
      // c(tau) = sum_{j<Wd} x_j x_{j+tau} is computed as IFFT(conj(FFT(a)) * FFT(x)).
      const Wd = W - tauMax;
      re.fill(0); im.fill(0); re2.fill(0); im2.fill(0);
      for (let i = 0; i < W; i++) re[i] = seg[i];
      for (let i = 0; i < Wd; i++) re2[i] = seg[i];
      fft(re, im);
      fft(re2, im2);
      for (let i = 0; i < M; i++) {
        // Z = conj(A) * X, then conj(Z) for the inverse-by-forward trick
        const zr = re2[i] * re[i] + im2[i] * im[i];
        const zi = re2[i] * im[i] - im2[i] * re[i];
        re[i] = zr; im[i] = -zi;
      }
      fft(re, im); // conj(FFT(conj(Z))) / M = IFFT(Z); the real part is unaffected by the outer conj
      cum[0] = 0;
      for (let i = 0; i < W; i++) cum[i + 1] = cum[i] + seg[i] * seg[i];
      const e1 = cum[Wd];
      for (let tau = 0; tau <= tauMax; tau++) {
        const e2 = cum[tau + Wd] - cum[tau];
        d[tau] = Math.max(0, e1 + e2 - (2 * re[tau]) / M);
      }
      cm[0] = 1;
      let run = 0;
      for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; cm[tau] = run > 0 ? (d[tau] * tau) / run : 1; }
      let tau = -1;
      for (let t = tauMin; t <= tauMax; t++) {
        if (cm[t] < 0.15) { while (t + 1 <= tauMax && cm[t + 1] < cm[t]) t++; tau = t; break; }
      }
      if (tau < 0) {
        let best = Infinity;
        for (let t = tauMin; t <= tauMax; t++) if (cm[t] < best) { best = cm[t]; tau = t; }
        if (best > 0.35) continue; // unvoiced
      }
      // parabolic refinement
      let tf = tau;
      if (tau > tauMin && tau < tauMax) {
        const a = cm[tau - 1], b = cm[tau], c = cm[tau + 1], den = a - 2 * b + c;
        if (Math.abs(den) > 1e-12) tf = tau + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den));
      }
      raw[f] = sr / tf;
      voiced[f] = 1;
    }
    const vals = [];
    for (let f = 0; f < frames; f++) if (voiced[f]) vals.push(raw[f]);
    if (!vals.length) throw new Error("Couldn't find a pitch. Try a single sustained note.");
    const f0 = median(vals);
    const okIdx = [];
    for (let f = 0; f < frames; f++) if (voiced[f] && Math.abs(Math.log2(raw[f] / f0)) < 0.5) okIdx.push(f);
    if (!okIdx.length) throw new Error("Couldn't find a steady pitch.");
    // np.interp over the good frames (ends held)
    const track = new Float64Array(frames);
    let j = 0;
    for (let f = 0; f < frames; f++) {
      while (j < okIdx.length - 1 && okIdx[j + 1] <= f) j++;
      const a = okIdx[j];
      if (f <= okIdx[0]) track[f] = raw[okIdx[0]];
      else if (f >= okIdx[okIdx.length - 1]) track[f] = raw[okIdx[okIdx.length - 1]];
      else { const b = okIdx[j + 1]; const t = (f - a) / (b - a); track[f] = raw[a] * (1 - t) + raw[b] * t; }
    }
    return { f0, track: medfilt(track, 5) };
  }

  // ---------- 4. harmonic peaks ----------
  function parabolicPeak(mag, base, idx) {
    // mag[base + idx] is the frame's bin idx
    const i = Math.min(Math.max(idx, 1), BINS - 2);
    const eps = 1e-12;
    const a = Math.log(mag[base + i - 1] + eps), b = Math.log(mag[base + i] + eps), c = Math.log(mag[base + i + 1] + eps);
    const den = a - 2 * b + c;
    let p = Math.abs(den) > eps ? (0.5 * (a - c)) / den : 0;
    p = Math.max(-0.5, Math.min(0.5, p));
    const lobe = sinc(p) / (1 - p * p);
    return [i + p, mag[base + i] / lobe];
  }

  function modelRatios(n, B) {
    const r = new Float64Array(n);
    for (let k = 1; k <= n; k++) r[k - 1] = (k * Math.sqrt(1 + B * k * k)) / Math.sqrt(1 + B);
    return r;
  }

  function estimateInharmonicity(mag, binHz, f0, frames) {
    const spec = new Float64Array(BINS);
    for (const f of frames) for (let b = 0; b < BINS; b++) spec[b] += mag[f * BINS + b];
    for (let b = 0; b < BINS; b++) spec[b] /= frames.length;
    let top = 0;
    for (let b = 0; b < BINS; b++) if (spec[b] > top) top = spec[b];
    const limit = Math.min(MAX_FREQ, binHz * (BINS - 1));
    const ks = [], fs = [];
    let B = 0, misses = 0;
    for (let k = 1; k < 400; k++) {
      const pred = modelRatios(k, B)[k - 1] * f0;
      const lo = Math.max(1, Math.floor((pred - 0.3 * f0) / binHz));
      const hi = Math.ceil((pred + 0.3 * f0) / binHz);
      if (hi >= BINS - 1 || pred > limit) break;
      let i = lo;
      for (let b = lo; b <= hi; b++) if (spec[b] > spec[i]) i = b;
      if (!(lo < i && i < hi && spec[i] / top > 1e-3)) {
        if (++misses >= 3) break;
        continue;
      }
      misses = 0;
      const [fbin] = parabolicPeak(spec, 0, i);
      ks.push(k); fs.push(fbin * binHz);
      if (ks.length >= 4) {
        const x = ks.map((v) => v * v), yv = ks.map((v, n) => (fs[n] / v) ** 2);
        const [slope, intercept] = polyfit1(x, yv);
        B = intercept > 0 ? Math.min(0.01, Math.max(0, slope / intercept)) : 0;
      }
    }
    return { B, used: ks.length, ks, fs };
  }

  // Returns frame_amps and frame_freqs, each frames x PARTIALS (Float64Array).
  function trackHarmonics(mag, frames, binHz, f0, track, ratios) {
    const P = PARTIALS, nyq = binHz * (BINS - 1);
    const amps = new Float64Array(frames * P), pf = new Float64Array(frames * P);
    const cum = new Float64Array(BINS);
    for (let t = 0; t < frames; t++) {
      const base = t * BINS;
      let run = 0;
      for (let b = 0; b < BINS; b++) { const m = mag[base + b]; run += m * m; cum[b] = run; }
      const ft = track[t];
      for (let k = 1; k <= P; k++) {
        const o = t * P + k - 1;
        const target = ratios[k - 1] * ft;
        pf[o] = target;
        if (ratios[k - 1] * f0 > MAX_FREQ) continue;
        const half = Math.min(SEARCH_TOL * target, MAX_HALF_WIDTH * ft);
        if (!(target <= MAX_FREQ && target + half < nyq)) continue;
        const centre = Math.round(target / binHz);
        let lo = Math.floor((target - half) / binHz), hi = Math.ceil((target + half) / binHz);
        lo = Math.min(Math.max(Math.min(lo, centre - 1), 1), BINS - 2);
        hi = Math.min(Math.max(Math.max(hi, centre + 1), 1), BINS - 2);
        let local = lo;
        for (let b = lo; b <= hi; b++) if (mag[base + b] > mag[base + local]) local = b;
        const [fbin] = parabolicPeak(mag, base, local);
        const below = (k > 1 ? ratios[k - 2] : 0) * ft;
        const above = ratios[k] * ft;
        let bLo = Math.min(Math.max(Math.ceil((0.5 * (below + target)) / binHz), 1), BINS - 1);
        let bHi = Math.min(Math.max(Math.floor((0.5 * (target + above)) / binHz), 1), BINS - 1);
        bLo = Math.min(bLo, local - 1); bHi = Math.max(bHi, local + 1);
        const energy = cum[Math.min(bHi, BINS - 1)] - cum[Math.max(bLo - 1, 0)];
        amps[o] = Math.sqrt(Math.max(energy, 0) * HANN_POWER);
        pf[o] = fbin * binHz;
      }
    }
    return { amps, freqs: pf };
  }

  function refineTrack(fa, ff, ratios, track, frames) {
    const n = 8, P = PARTIALS;
    const out = Float64Array.from(track);
    for (let t = 0; t < frames; t++) {
      let ws = 0, s = 0;
      for (let k = 1; k <= n; k++) {
        const w = (fa[t * P + k - 1] * k) ** 2;
        ws += w; s += (ff[t * P + k - 1] / ratios[k - 1]) * w;
      }
      if (ws > 0) out[t] = s / ws;
      const lo = track[t] * Math.pow(2, -0.5 / 12), hi = track[t] * Math.pow(2, 0.5 / 12);
      out[t] = Math.min(hi, Math.max(lo, out[t]));
    }
    return medfilt(out, 5);
  }

  // ---------- 5. audible / steady ----------
  function audibleFrames(y, frames) {
    const rms = new Float64Array(frames);
    let max = 0;
    for (let f = 0; f < frames; f++) {
      const c = f * HOP; let s = 0;
      for (let i = c - N_FFT / 2; i < c + N_FFT / 2; i++) { const v = i >= 0 && i < y.length ? y[i] : 0; s += v * v; }
      rms[f] = Math.sqrt(s / N_FFT);
      if (rms[f] > max) max = rms[f];
    }
    const out = new Uint8Array(frames);
    for (let f = 0; f < frames; f++) out[f] = 20 * Math.log10(Math.max(rms[f], 1e-10) / (max + 1e-12)) > -FLOOR_DB ? 1 : 0;
    return out;
  }
  function steadyFrames(audible, sr) {
    const n = audible.length;
    const first = Math.min(Math.ceil(((ATTACK_MS / 1000) * sr) / HOP), n - 1);
    const last = n - EDGE_FRAMES > first ? n - EDGE_FRAMES : n;
    const idx = [], loud = [];
    for (let i = first; i < last; i++) { idx.push(i); if (audible[i]) loud.push(i); }
    return loud.length ? loud : idx;
  }

  // ---------- frames table (make_frames / downsample_frames) ----------
  function downsample(values, frames, rows, perRow, P = PARTIALS) {
    const out = new Float64Array(rows * P);
    // running integral per partial, read at fractional edges
    const integral = new Float64Array((frames + 1) * P);
    for (let t = 0; t < frames; t++) for (let k = 0; k < P; k++) integral[(t + 1) * P + k] = integral[t * P + k] + values[t * P + k];
    const at = (pos, k) => {
      if (pos >= frames) return integral[frames * P + k];
      const i = Math.floor(pos), f = pos - i;
      return integral[i * P + k] * (1 - f) + integral[(i + 1) * P + k] * f;
    };
    for (let r = 0; r < rows; r++) {
      const a = r * perRow, b = (r + 1) * perRow;
      for (let k = 0; k < P; k++) out[r * P + k] = (at(b, k) - at(a, k)) / perRow;
    }
    return out;
  }

  // ---------- noise layer ----------
  // What's left after the partials, as RMS amplitude in NOISE_BANDS log-spaced bands per
  // STFT frame. Bins near a tracked partial are skipped; the median of the remaining bins
  // (/ ln 2, the median of an exponential distribution) keeps partial skirts out.
  // With this STFT's scaling, white noise of power p spreads 3p over the positive bins.
  const NOISE_BANDS = 24, NOISE_LO = 60, NOISE_HI = 16000;
  function noiseEdges(sr) {
    const hi = Math.min(NOISE_HI, 0.45 * sr);
    return Array.from({ length: NOISE_BANDS + 1 }, (_, i) => NOISE_LO * Math.pow(hi / NOISE_LO, i / NOISE_BANDS));
  }
  function measureNoise(mag, frames, binHz, sr, fa, ff, audible) {
    const edges = noiseEdges(sr), P = PARTIALS;
    const out = new Float64Array(frames * NOISE_BANDS);
    const skip = new Uint8Array(BINS), vals = new Float64Array(BINS);
    const band = edges.map((e) => Math.round(e / binHz));
    for (let t = 0; t < frames; t++) {
      if (!audible[t]) continue;
      skip.fill(0);
      let loud = 0;
      for (let k = 0; k < P; k++) loud = Math.max(loud, fa[t * P + k]);
      for (let k = 0; k < P; k++) {
        if (fa[t * P + k] < loud * 1e-3) continue;
        const c = Math.round(ff[t * P + k] / binHz);
        for (let b = Math.max(0, c - 4); b <= Math.min(BINS - 1, c + 4); b++) skip[b] = 1;
      }
      const base = t * BINS;
      for (let i = 0; i < NOISE_BANDS; i++) {
        const lo = Math.max(1, band[i]), hi = Math.min(BINS - 1, Math.max(lo + 1, band[i + 1]));
        let n = 0;
        for (let b = lo; b < hi; b++) if (!skip[b]) vals[n++] = mag[base + b] * mag[base + b];
        if (!n) continue;
        const med = median(vals.subarray(0, n)) / Math.LN2;
        out[t * NOISE_BANDS + i] = Math.sqrt((med * (hi - lo)) / 3);
      }
    }
    return { values: out, edges };
  }

  // Spectrogram for display: up to 400 columns x 160 rows, 0..maxHz, 70 dB range -> 0..255.
  function spectrogram(mag, frames, binHz, f0) {
    const cols = Math.min(400, frames), rowsN = 160;
    const maxHz = Math.min(binHz * (BINS - 1), Math.max(3000, f0 * 40));
    const pow = new Float64Array(cols * rowsN);
    let max = 1e-20;
    for (let c = 0; c < cols; c++) {
      const t0 = Math.floor((c * frames) / cols), t1 = Math.max(t0 + 1, Math.floor(((c + 1) * frames) / cols));
      for (let r = 0; r < rowsN; r++) {
        const b0 = Math.floor((r * maxHz) / rowsN / binHz), b1 = Math.max(b0 + 1, Math.floor(((r + 1) * maxHz) / rowsN / binHz));
        let s = 0;
        for (let t = t0; t < t1; t++) for (let b = b0; b < b1 && b < BINS; b++) s += mag[t * BINS + b] ** 2;
        s /= (t1 - t0) * (b1 - b0);
        pow[c * rowsN + r] = s;
        if (s > max) max = s;
      }
    }
    const data = new Uint8Array(cols * rowsN);
    for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, Math.round(255 * (1 + (10 * Math.log10(pow[i] / max + 1e-30)) / 70))));
    return { cols, rows: rowsN, maxHz, seconds: (frames * HOP) / (binHz * N_FFT), data };
  }

  // instrument.py find_loop
  function findLoop(amps, rows) {
    const P = PARTIALS;
    const level = new Float64Array(rows);
    let max = -Infinity;
    for (let r = 0; r < rows; r++) {
      let s = 0;
      for (let k = 0; k < P; k++) s += amps[r * P + k] ** 2;
      level[r] = 20 * Math.log10(Math.sqrt(s) + 1e-9);
      if (level[r] > max) max = level[r];
    }
    let start = -1, end = -1;
    for (let r = 0; r < rows; r++) if (level[r] >= max - 6) { if (start < 0) start = r; end = r; }
    if ((end - start) * ROW_MS < 300) return null;
    const t = [], l = [];
    for (let r = start; r <= end; r++) { t.push((r * ROW_MS) / 1000); l.push(level[r]); }
    if (polyfit1(t, l)[0] < -4) return null;
    return [start + Math.floor((end - start) / 4), end - Math.floor((end - start) / 4)];
  }

  // ---------- pipeline ----------
  function analyze(input, sr, progress = () => {}) {
    let y = input.length > MAX_SECONDS * sr ? input.subarray(0, MAX_SECONDS * sr) : input;
    progress("Trimming silence");
    y = trimLeading(y);
    if (y.length < sr * 0.1) throw new Error("That sound is too short. Try at least half a second.");
    progress("Running the FFT");
    const { mag, frames } = stft(y);
    const binHz = sr / N_FFT;
    const audible = audibleFrames(y, frames);
    progress("Finding the pitch");
    let { f0, track } = estimatePitch(y, sr, frames, audible);
    const steady = steadyFrames(audible, sr);
    progress("Measuring the stretch");
    const early = steady.slice(0, Math.max(4, Math.floor((0.5 * sr) / HOP)));
    const inh = estimateInharmonicity(mag, binHz, f0, early);
    const f0Initial = f0;
    let B = inh.B;
    if (B >= 0.01) B = 0;
    const model = modelRatios(PARTIALS + 1, B);
    progress("Tracking 64 partials");
    let h = trackHarmonics(mag, frames, binHz, f0, track, model);
    const refined = refineTrack(h.amps, h.freqs, model, track, frames);
    const aud = [];
    for (let t = 0; t < frames; t++) if (audible[t]) aud.push(t);
    track = refined;
    if (aud.length) f0 = median(aud.map((t) => track[t]));
    progress("Tracking 64 partials (second pass)");
    h = trackHarmonics(mag, frames, binHz, f0, track, model);
    const P = PARTIALS;
    for (let t = 0; t < frames; t++) if (!audible[t]) for (let k = 0; k < P; k++) h.amps[t * P + k] = 0;

    // static ratios (fallback for rows where a partial is too quiet)
    const statAmp = new Float64Array(P), statRatio = new Float64Array(P), wsum = new Float64Array(P);
    for (const t of steady) for (let k = 0; k < P; k++) {
      const a = h.amps[t * P + k];
      statAmp[k] += a; wsum[k] += a; statRatio[k] += (h.freqs[t * P + k] / track[t]) * a;
    }
    let peak = 0;
    for (let k = 0; k < P; k++) { statAmp[k] /= steady.length; if (statAmp[k] > peak) peak = statAmp[k]; }
    for (let k = 0; k < P; k++) {
      const heard = wsum[k] > 0 && statAmp[k] / (peak || 1) >= 1e-3;
      statRatio[k] = heard ? statRatio[k] / wsum[k] : model[k];
      if (model[k] * f0 > MAX_FREQ) statRatio[k] = k + 1;
    }

    progress("Building the instrument");
    const rows = Math.ceil(((y.length / sr) * 1000) / ROW_MS);
    const perRow = ((ROW_MS / 1000) * sr) / HOP;
    const table = downsample(h.amps, frames, rows, perRow);
    let tmax = 0;
    for (let i = 0; i < table.length; i++) if (table[i] > tmax) tmax = table[i];
    const amps = new Float32Array(rows * P);
    for (let i = 0; i < table.length; i++) amps[i] = tmax > 0 ? table[i] / tmax : 0;
    const wf = new Float64Array(frames * P);
    for (let i = 0; i < wf.length; i++) wf[i] = (h.freqs[i] / f0) * h.amps[i];
    const weighted = downsample(wf, frames, rows, perRow);
    let wmax = 0;
    for (let i = 0; i < table.length; i++) if (table[i] > wmax) wmax = table[i];
    const ratios = new Float32Array(rows * P);
    for (let r = 0; r < rows; r++) for (let k = 0; k < P; k++) {
      const i = r * P + k;
      ratios[i] = table[i] > 1e-3 * wmax ? weighted[i] / table[i] : statRatio[k];
    }
    progress("Measuring the noise");
    const nz = measureNoise(mag, frames, binHz, sr, h.amps, h.freqs, audible);
    const nTable = downsample(nz.values, frames, rows, perRow, NOISE_BANDS);
    const noise = new Float32Array(rows * NOISE_BANDS);
    for (let i = 0; i < noise.length; i++) noise[i] = tmax > 0 ? nTable[i] / tmax : 0;
    const spec = spectrogram(mag, frames, binHz, f0);
    let peakRms = 0;
    for (let r = 0; r < rows; r++) {
      let s = 0;
      for (let k = 0; k < P; k++) s += amps[r * P + k] ** 2;
      peakRms = Math.max(peakRms, Math.sqrt(s / 2));
    }
    const root = Math.round(69 + 12 * Math.log2(f0 / 440));
    return {
      f0, root, B, rows, partials: P, rowMs: ROW_MS,
      diag: { trimmedLength: y.length, steady0: steady[0], steadyN: steady.length, earlyN: early.length, f0Initial, stretchFrom: inh.used, ks: inh.ks, fk: inh.fs.map((v, i) => v / inh.ks[i]) },
      gain: 0.25 / Math.max(peakRms, 1e-9),
      loop: findLoop(amps, rows),
      amps, ratios,
      noise, noiseBands: NOISE_BANDS, noiseEdges: nz.edges,
      spec,
    };
  }

  root.AdditiveAnalyzer = { analyze, N_FFT, HOP, PARTIALS, ROW_MS, NOISE_BANDS };
})(typeof self !== "undefined" ? self : globalThis);
