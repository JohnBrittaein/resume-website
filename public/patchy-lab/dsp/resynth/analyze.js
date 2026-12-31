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
  // Partials per sample: enough for harmonics to reach MAX_FREQ, between 64 and 128 (set per analysis).
  let PARTIALS = 64;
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
    const mag = new Float32Array(frames * BINS), phase = new Float32Array(frames * BINS);
    for (let f = 0; f < frames; f++) {
      const start = f * HOP - N_FFT / 2;
      for (let i = 0; i < N_FFT; i++) { const n = start + i; re[i] = n >= 0 && n < x.length ? x[n] * win[i] : 0; im[i] = 0; }
      fft(re, im);
      const o = f * BINS;
      for (let b = 0; b < BINS; b++) {
        mag[o + b] = Math.hypot(re[b], im[b]) * scale;
        phase[o + b] = Math.atan2(im[b], re[b]) + Math.PI * (b & 1);
      }
    }
    return { mag, phase, frames, length: x.length };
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
    if (!vals.length) return null;
    const f0 = median(vals);
    const okIdx = [];
    for (let f = 0; f < frames; f++) if (voiced[f] && Math.abs(Math.log2(raw[f] / f0)) < 0.5) okIdx.push(f);
    if (!okIdx.length) return null;
    // drop short runs read a few semitones off (a strong overtone can pull YIN to 4/5 or 5/6 of the
    // pitch): compare each frame with the median of the voiced frames around it. Glides and note
    // changes pass, since a running median follows both.
    {
      const keep = [];
      for (let i = 0; i < okIdx.length; i++) {
        const w = [];
        for (let j = Math.max(0, i - 12); j <= Math.min(okIdx.length - 1, i + 12); j++) if (Math.abs(okIdx[j] - okIdx[i]) <= 16) w.push(raw[okIdx[j]]);
        if (Math.abs(12 * Math.log2(raw[okIdx[i]] / median(w))) < 1.5) keep.push(okIdx[i]);
      }
      if (keep.length) okIdx.splice(0, okIdx.length, ...keep);
    }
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
  function trackHarmonics(mag, frames, binHz, f0, track, ratios, phase) {
    const P = PARTIALS, nyq = binHz * (BINS - 1);
    const amps = new Float64Array(frames * P), pf = new Float64Array(frames * P);
    const peak = new Float64Array(frames * P), ph = new Float64Array(frames * P);
    const band = new Float64Array(BINS);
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
        if (phase) {
          // a real partial stands well above the median of its band; otherwise there is no sine here
          let n = 0;
          for (let b = bLo; b <= bHi; b++) band[n++] = mag[base + b];
          const med = median(band.subarray(0, n));
          if (mag[base + local] > 3 * med) { peak[o] = localAmp(mag, base, local); ph[o] = phase[base + local]; }
        }
      }
    }
    return { amps, freqs: pf, peak, phase: ph };
  }

  // A weak partial that only clears the peak test for a few frames is noise poking through, and as
  // a sine it whistles. Such runs are dropped (they stay in the residual) when all of these hold:
  // shorter than ~50 ms after joining gaps of up to 2 frames, more than 30 dB below the strongest
  // partial, and not starting at an onset (the start of the note, or a jump in level like a new
  // syllable or a re-struck note), where short-lived partials are real.
  function dropBlips(amps, P, frames, audible) {
    const lvl = new Float64Array(frames), top = new Float64Array(frames);
    for (let t = 0; t < frames; t++) {
      let e = 0, m = 0;
      for (let k = 0; k < P; k++) { const v = amps[t * P + k]; e += v * v; if (v > m) m = v; }
      lvl[t] = 10 * Math.log10(e + 1e-20); top[t] = m;
    }
    const onset = new Uint8Array(frames);
    let first = 0;
    while (first < frames && !audible[first]) first++;
    for (let t = first; t < Math.min(frames, first + 9); t++) onset[t] = 1;
    for (let t = 3; t < frames; t++) if (lvl[t] - Math.min(lvl[t - 1], lvl[t - 2], lvl[t - 3]) > 6) for (let u = Math.max(0, t - 3); u <= Math.min(frames - 1, t + 3); u++) onset[u] = 1;
    for (let k = 1; k < P; k++) {
      let t = 0;
      while (t < frames) {
        if (amps[t * P + k] <= 0) { t++; continue; }
        // the run, joining gaps of up to 2 frames
        let e = t, last = t;
        while (e < frames) {
          if (amps[e * P + k] > 0) { last = e; e++; continue; }
          if (e - last <= 2) { e++; continue; }
          break;
        }
        const end = last + 1;
        if (end - t < 5 && !onset[t]) {
          let weak = true;
          for (let u = t; u < end && weak; u++) if (amps[u * P + k] > top[u] * 0.0316) weak = false;
          if (weak) for (let u = t; u < end; u++) amps[u * P + k] = 0;
        }
        t = end;
      }
    }
  }

  // Sine amplitude from the energy within +/-3 bins of a peak (the Hann main lobe).
  function localAmp(mag, base, c) {
    let e = 0;
    for (let b = Math.max(1, c - 3); b <= Math.min(BINS - 1, c + 3); b++) e += mag[base + b] * mag[base + b];
    return Math.sqrt(e * HANN_POWER);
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

  // ---------- harmonic or not ----------
  // Share of the prominent spectral peaks (12 dB above their surroundings) that sit on the
  // harmonic series. Returns { harmonic share, prominent energy share }.
  function harmonicity(mag, binHz, f0, B, frames) {
    const spec = new Float64Array(BINS);
    for (const f of frames) for (let b = 0; b < BINS; b++) spec[b] += mag[f * BINS + b] ** 2;
    let total = 0, top = 0;
    for (let b = 1; b < BINS; b++) { total += spec[b]; top = Math.max(top, spec[b]); }
    const maxBin = Math.min(BINS - 12, Math.floor(16000 / binHz));
    const win = new Float64Array(21);
    let prom = 0, harm = 0;
    for (let b = 3; b < maxBin; b++) {
      const v = spec[b];
      if (!(v > spec[b - 1] && v >= spec[b + 1] && v > top * 1e-6)) continue;
      for (let i = -10; i <= 10; i++) win[i + 10] = spec[Math.max(1, b + i)];
      if (v < 16 * median(win)) continue;
      const e = spec[b - 1] + v + spec[b + 1];
      prom += e;
      if (f0) {
        const f = b * binHz;
        const k = Math.max(1, Math.round(f / f0));
        let best = Infinity;
        for (let j = Math.max(1, k - 1); j <= k + 1; j++) best = Math.min(best, Math.abs(f - modelRatios(j, B)[j - 1] * f0));
        if (best < 0.1 * f0 + binHz) harm += e;
      }
    }
    return { harmonic: prom > 0 ? harm / prom : 1, prominent: total > 0 ? prom / total : 0 };
  }

  // ---------- general partial tracking (McAulay-Quatieri style) ----------
  // Peaks in every frame are joined into tracks by nearest frequency; tracks are born and die
  // over time. The 64 strongest tracks become the partials, ordered by frequency.
  function trackPeaks(mag, phase, frames, binHz, audible) {
    let gmax = 0;
    for (let i = 0; i < mag.length; i++) if (mag[i] > gmax) gmax = mag[i];
    const thr = gmax * 3e-4; // -70 dB
    const maxBin = Math.min(BINS - 4, Math.floor(MAX_FREQ / binHz));
    const tracks = [];
    let active = [];
    const win = new Float64Array(17);
    for (let t = 0; t < frames; t++) {
      const peaks = [];
      if (audible[t]) {
        const base = t * BINS;
        for (let b = 3; b < maxBin; b++) {
          const m = mag[base + b];
          if (!(m > thr && m > mag[base + b - 1] && m >= mag[base + b + 1] && m > mag[base + b - 2] && m >= mag[base + b + 2])) continue;
          for (let i = -8; i <= 8; i++) win[i + 8] = mag[base + Math.max(1, Math.min(BINS - 1, b + i))];
          if (m < 3 * median(win)) continue;
          const [fbin] = parabolicPeak(mag, base, b);
          peaks.push({ f: fbin * binHz, a: localAmp(mag, base, b), p: phase[base + b] });
        }
        peaks.sort((x, y) => y.a - x.a);
        peaks.length = Math.min(peaks.length, 100);
      }
      const pairs = [];
      active.forEach((tr, i) => peaks.forEach((pk, j) => {
        const d = Math.abs(tr.f - pk.f);
        if (d < Math.max(2 * binHz, 0.03 * pk.f)) pairs.push([d, i, j]);
      }));
      pairs.sort((x, y) => x[0] - y[0]);
      const usedT = new Set(), usedP = new Set();
      for (const [, i, j] of pairs) {
        if (usedT.has(i) || usedP.has(j)) continue;
        usedT.add(i); usedP.add(j);
        const tr = active[i], pk = peaks[j];
        tr.points.push({ t, ...pk });
        tr.f = pk.f; tr.miss = 0;
      }
      active.forEach((tr, i) => { if (!usedT.has(i)) tr.miss++; });
      active = active.filter((tr) => tr.miss <= 2);
      peaks.forEach((pk, j) => {
        if (usedP.has(j)) return;
        const tr = { f: pk.f, miss: 0, points: [{ t, ...pk }] };
        active.push(tr);
        tracks.push(tr);
      });
    }
    const kept = tracks.filter((tr) => tr.points.length >= 3)
      .map((tr) => ({ ...tr, score: tr.points.reduce((s, p) => s + p.a * p.a, 0), mf: median(tr.points.map((p) => p.f)) }))
      .sort((x, y) => y.score - x.score).slice(0, PARTIALS)
      .sort((x, y) => x.mf - y.mf);
    const P = PARTIALS;
    const fa = new Float64Array(frames * P), ff = new Float64Array(frames * P), fp = new Float64Array(frames * P);
    kept.forEach((tr, s) => {
      for (const pt of tr.points) { fa[pt.t * P + s] = pt.a; ff[pt.t * P + s] = pt.f; fp[pt.t * P + s] = pt.p; }
      // hold the nearest known frequency where the track is silent
      let last = tr.points[0].f;
      for (let t = 0; t < frames; t++) { if (fa[t * P + s] > 0) last = ff[t * P + s]; else ff[t * P + s] = last; }
    });
    const strongest = kept.reduce((b, tr) => (tr.score > b.score ? tr : b), { score: -1, mf: 0 });
    return { amps: fa, freqs: ff, phase: fp, tracks: kept.length, strongest: strongest.mf, lowest: kept.length ? kept[0].mf : 0 };
  }

  // ---------- sines with exact phase (McAulay-Quatieri cubic phase interpolation) ----------
  // Frame t is centred on sample t*HOP. Between frames each partial's phase is a cubic that
  // matches the measured frequency and phase at both ends; amplitude is linear.
  function synthSines(len, frames, fa, ff, fp, sr) {
    const P = PARTIALS, H = HOP, out = new Float32Array(len);
    for (let s = 0; s < P; s++) {
      for (let t = 0; t < frames - 1; t++) {
        const a0 = fa[t * P + s], a1 = fa[(t + 1) * P + s];
        if (a0 === 0 && a1 === 0) continue;
        const n0 = t * H;
        if (n0 >= len) break;
        let w0 = (2 * Math.PI * ff[t * P + s]) / sr, w1 = (2 * Math.PI * ff[(t + 1) * P + s]) / sr;
        let p0 = fp[t * P + s], p1 = fp[(t + 1) * P + s];
        if (a0 === 0) { w0 = w1; p0 = p1 - w1 * H; }
        if (a1 === 0) { w1 = w0; p1 = p0 + w0 * H; }
        const M = Math.round((p0 + w0 * H - p1 + ((w1 - w0) * H) / 2) / (2 * Math.PI));
        const d = p1 - p0 - w0 * H + 2 * Math.PI * M;
        const al = (3 / (H * H)) * d - (w1 - w0) / H;
        const be = (-2 / (H * H * H)) * d + (w1 - w0) / (H * H);
        const end = Math.min(H, len - n0);
        for (let i = 0; i < end; i++) out[n0 + i] += (a0 + ((a1 - a0) * i) / H) * Math.cos(p0 + w0 * i + al * i * i + be * i * i * i);
      }
    }
    return out;
  }

  // Phase of one partial at every sample (same cubic interpolation as synthSines); NaN where silent.
  function partialPhase(slot, len, frames, fa, ff, fp, sr) {
    const P = PARTIALS, H = HOP, out = new Float64Array(len).fill(NaN);
    for (let t = 0; t < frames - 1; t++) {
      const a0 = fa[t * P + slot], a1 = fa[(t + 1) * P + slot];
      if (a0 === 0 || a1 === 0) continue;
      const n0 = t * H;
      if (n0 >= len) break;
      const w0 = (2 * Math.PI * ff[t * P + slot]) / sr, w1 = (2 * Math.PI * ff[(t + 1) * P + slot]) / sr;
      const p0 = fp[t * P + slot], p1 = fp[(t + 1) * P + slot];
      const M = Math.round((p0 + w0 * H - p1 + ((w1 - w0) * H) / 2) / (2 * Math.PI));
      const d = p1 - p0 - w0 * H + 2 * Math.PI * M;
      const al = (3 / (H * H)) * d - (w1 - w0) / H, be = (-2 / (H * H * H)) * d + (w1 - w0) / (H * H);
      for (let i = 0; i < Math.min(H, len - n0); i++) out[n0 + i] = p0 + w0 * i + al * i * i + be * i * i * i;
    }
    return out;
  }

  // ---------- how the partials line up ----------
  // Each partial's phase relative to ratio_k times the lowest partial's phase, at the first steady
  // frame for sounds that ring out, or a quarter of the way into the steady part for sustained ones
  // (a bowed or blown tone settles into its shape). Starting every note this way keeps that shape.
  function phaseAlignment(fa, ff, fp, steady, sustained) {
    const P = PARTIALS;
    const from = sustained ? steady.slice(Math.floor(steady.length * 0.25)) : steady;
    let t = from.find((t) => fa[t * P] > 0);
    if (t === undefined) t = steady.find((t) => fa[t * P] > 0);
    if (t === undefined) return null;
    const rel = new Array(P), ratio = new Array(P), two = 2 * Math.PI;
    for (let k = 0; k < P; k++) {
      ratio[k] = ff[t * P + k] / ff[t * P];
      rel[k] = fa[t * P + k] > 0 ? ((((fp[t * P + k] - ratio[k] * fp[t * P]) % two) + two) % two) : null;
    }
    return { rel, ratio };
  }

  // ---------- pitch-synchronous noise ----------
  // How the residual's energy rises and falls within each vibration: the high-passed residual
  // squared, folded by the lowest partial's phase into 16 bins over the steady part. Stored as
  // amplitude gains with mean power 1; null when the noise doesn't pulse noticeably.
  function noisePulse(res, phase1, steady, frames) {
    const B = 16, E = new Float64Array(B), C = new Float64Array(B), two = 2 * Math.PI;
    if (!steady.length) return null;
    const a = steady[0] * HOP, b = Math.min(res.length, (steady[steady.length - 1] + 1) * HOP);
    for (let n = Math.max(1, a); n < b; n++) {
      const th = phase1[n];
      if (!Number.isFinite(th)) continue;
      const hp = res[n] - res[n - 1];
      const bin = Math.floor(((((th % two) + two) % two) / two) * B) % B;
      E[bin] += hp * hp; C[bin]++;
    }
    for (let i = 0; i < B; i++) { if (!C[i]) return null; E[i] /= C[i]; }
    const sm = E.map((_, i) => 0.25 * E[(i + B - 1) % B] + 0.5 * E[i] + 0.25 * E[(i + 1) % B]);
    const mean = sm.reduce((x, y) => x + y, 0) / B;
    if (!(mean > 0)) return null;
    const g = Array.from(sm, (v) => Math.sqrt(v / mean));
    // only a clear pulse once per vibration: depth 1.5x or more, and its once-per-cycle component
    // stronger than twice-per-cycle (a double hump is leftover beating between partials, not breath)
    let c1 = 0, s1 = 0, c2 = 0, s2 = 0;
    g.forEach((v, i) => { const a = (2 * Math.PI * i) / B; c1 += v * Math.cos(a); s1 += v * Math.sin(a); c2 += v * Math.cos(2 * a); s2 += v * Math.sin(2 * a); });
    const depth = Math.max(...g) / Math.max(1e-6, Math.min(...g));
    return depth < 1.5 || Math.hypot(c1, s1) < Math.hypot(c2, s2) ? null : g.map((v) => +v.toFixed(4));
  }

  // ---------- residual model ----------
  // The residual (original minus sines) is measured every 10 ms with a 2048-point FFT and split
  // into a noise floor in RES_BANDS ERB-spaced bands, and noise riding on each partial (the
  // energy within +/-0.3 f0 of it, above the floor), as in bandwidth-enhanced additive synthesis.
  // With this STFT's scaling, noise of power p spreads 3p over the positive-frequency bins.
  const RES_BANDS = 64, RES_N = 2048;
  function resEdges(sr) {
    const hi = Math.min(20000, 0.45 * sr), erb = (f) => 21.4 * Math.log10(1 + 0.00437 * f);
    const inv = (e) => (Math.pow(10, e / 21.4) - 1) / 0.00437, e0 = erb(40), e1 = erb(hi);
    return Array.from({ length: RES_BANDS + 1 }, (_, i) => inv(e0 + ((e1 - e0) * i) / RES_BANDS));
  }
  function residualModel(res, sr, rows, amps, ratios, f0, harmonic) {
    const P = PARTIALS, N = RES_N, half = N / 2 + 1, hop = (ROW_MS / 1000) * sr, binHz = sr / N;
    const edges = resEdges(sr);
    const win = new Float64Array(N);
    let wsum = 0;
    for (let i = 0; i < N; i++) { win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); wsum += win[i]; }
    const scale2 = (2 / wsum) ** 2;
    const bandOf = new Int16Array(half).fill(-1);
    for (let b = 1; b < half; b++) {
      const f = b * binHz;
      for (let i = 0; i < RES_BANDS; i++) if (f >= edges[i] && f < edges[i + 1]) { bandOf[b] = i; break; }
    }
    const fft = makeFFT(N), re = new Float64Array(N), im = new Float64Array(N), pw = new Float64Array(half);
    const owner = new Int16Array(half);
    const floor = new Float32Array(rows * RES_BANDS), pnoise = new Float32Array(rows * P);
    const sum = new Float64Array(RES_BANDS), cnt = new Int32Array(RES_BANDS), all = new Int32Array(RES_BANDS);
    for (let b = 1; b < half; b++) if (bandOf[b] >= 0) all[bandOf[b]]++;
    const psd = new Float64Array(RES_BANDS);
    // how far each partial's noise spreads around it (power-weighted RMS distance, as a fraction of f0)
    const spreadNum = new Float64Array(P), spreadDen = new Float64Array(P), centre = new Float64Array(P);
    for (let r = 0; r < rows; r++) {
      const start = Math.round((r + 0.5) * hop - N / 2);
      for (let i = 0; i < N; i++) { const n = start + i; re[i] = n >= 0 && n < res.length ? res[n] * win[i] : 0; im[i] = 0; }
      fft(re, im);
      for (let b = 0; b < half; b++) pw[b] = (re[b] * re[b] + im[b] * im[b]) * scale2;
      // bins near a sounding partial belong to it
      owner.fill(-1);
      for (let k = 0; k < P; k++) {
        if (amps[r * P + k] <= 0) continue;
        const fk = ratios[r * P + k] * f0, w = harmonic ? 0.3 * f0 : Math.max(30, 0.02 * fk);
        centre[k] = fk;
        for (let b = Math.max(1, Math.ceil((fk - w) / binHz)); b <= Math.min(half - 1, Math.floor((fk + w) / binHz)); b++) owner[b] = k;
      }
      sum.fill(0); cnt.fill(0);
      for (let b = 1; b < half; b++) if (owner[b] < 0 && bandOf[b] >= 0) { sum[bandOf[b]] += pw[b]; cnt[bandOf[b]]++; }
      // floor power density per band (bands with no free bins borrow from the nearest that has one)
      for (let i = 0; i < RES_BANDS; i++) psd[i] = cnt[i] ? sum[i] / cnt[i] / 3 / binHz : -1;
      for (let i = 0; i < RES_BANDS; i++) if (psd[i] < 0) {
        let d = 1;
        while (d < RES_BANDS && !((i - d >= 0 && psd[i - d] >= 0) || (i + d < RES_BANDS && psd[i + d] >= 0))) d++;
        psd[i] = i - d >= 0 && psd[i - d] >= 0 ? psd[i - d] : i + d < RES_BANDS && psd[i + d] >= 0 ? psd[i + d] : 0;
      }
      for (let i = 0; i < RES_BANDS; i++) floor[r * RES_BANDS + i] = Math.sqrt(psd[i] * (edges[i + 1] - edges[i]));
      // noise on each partial: its bins' power above the floor
      for (let k = 0; k < P; k++) {
        if (amps[r * P + k] <= 0) continue;
        let e = 0, n = 0, bi = -1;
        for (let b = 1; b < half; b++) if (owner[b] === k) { e += pw[b] / 3; n++; if (bi < 0) bi = bandOf[b]; }
        const flo = bi >= 0 ? psd[bi] * n * binHz : 0;
        pnoise[r * P + k] = Math.sqrt(Math.max(0, e - flo));
        if (bi >= 0) for (let b = 1; b < half; b++) if (owner[b] === k) {
          const ex = Math.max(0, pw[b] / 3 - psd[bi] * binHz), d = b * binHz - centre[k];
          spreadNum[k] += ex * d * d; spreadDen[k] += ex;
        }
      }
    }
    const spread = new Float32Array(P);
    for (let k = 0; k < P; k++) spread[k] = spreadDen[k] > 0 ? Math.sqrt(spreadNum[k] / spreadDen[k]) / f0 : 0.1;
    return { floor, pnoise, edges, spread };
  }

  // ---------- attack ----------
  // The first part of the residual when it is much louder than the steady residual: kept as a
  // short clip (15-60 ms) and played at the start of each note.
  function detectTransient(res, sr) {
    const w = Math.round(0.005 * sr), n = Math.floor(res.length / w);
    if (n < 8) return 0;
    const env = new Float64Array(n);
    for (let j = 0; j < n; j++) { let s = 0; for (let i = j * w; i < (j + 1) * w; i++) s += res[i] * res[i]; env[j] = Math.sqrt(s / w); }
    const after = Math.min(n - 1, Math.round(0.2 / 0.005));
    const steady = median(env.subarray(after < n - 4 ? after : 0)) || 1e-9;
    let pk = 0;
    for (let j = 1; j < Math.min(n, 30); j++) if (env[j] > env[pk]) pk = j;
    if (env[pk] < 6 * steady) return 0;
    let end = pk;
    while (end < n && end < 12 && env[end] > 2 * steady) end++;
    return Math.max(3, Math.min(12, end)) * w;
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
  // input: mono, or the left channel when right is given. Stereo is analyzed as mid (L+R)/2,
  // which everything below works on, plus side (L-R)/2 for the stereo image.
  // The figures here are for 44.1 and 48 kHz. A recording at twice that or more is brought down to it first, as in the app
  // (dsp/modules/resynth/analyze.cpp): every by-th sample of it after a low-pass, flat to 20 kHz (a sinc in a Kaiser window, 100 dB)
  function lowered(x, sr, by) {
    const half = 40 * by, to = sr / by, cut = (2 * (to / 2)) / sr, bessel = (v) => { let s = 1, t = 1; for (let k = 1; t > 1e-12 * s; k++) { t *= (v / 2 / k) ** 2; s += t; } return s; }, top = bessel(10.06), h = Float64Array.from({ length: 2 * half + 1 }, (_, i) => { const d = i - half, w = bessel(10.06 * Math.sqrt(Math.max(0, 1 - (d / half) ** 2))) / top; return w * (d ? Math.sin(Math.PI * cut * d) / (Math.PI * d) : cut); }), sum = h.reduce((p, v) => p + v, 0), y = new Float32Array(Math.ceil(x.length / by));
    for (let n = 0; n < y.length; n++) { const at = n * by, a = Math.max(0, at - half), b = Math.min(x.length - 1, at + half); let s = 0; for (let i = a; i <= b; i++) s += x[i] * h[i - at + half]; y[n] = s / sum; }
    return y;
  }
  function analyze(input, sr, progress = () => {}, right = null) {
    const by = sr > 60000 ? Math.round(sr / 48000) : 1; if (by > 1) { const most = MAX_SECONDS * sr, low = (x) => lowered(x.length > most ? x.subarray(0, most) : x, sr, by); return analyze(low(input), sr / by, progress, right && low(right)); }
    const cut = (a) => (a.length > MAX_SECONDS * sr ? a.subarray(0, MAX_SECONDS * sr) : a);
    let y = cut(input), side = null;
    if (right) {
      const r = cut(right), n = Math.min(y.length, r.length), mid = new Float32Array(n);
      side = new Float32Array(n);
      let em = 0, es = 0;
      for (let i = 0; i < n; i++) { mid[i] = (y[i] + r[i]) / 2; side[i] = (y[i] - r[i]) / 2; em += mid[i] * mid[i]; es += side[i] * side[i]; }
      y = mid;
      if (!(es > 1e-5 * em)) side = null; // effectively mono
    }
    const untrimmed = y;
    progress("Trimming silence");
    y = trimLeading(y);
    if (side) side = side.subarray(untrimmed.length - y.length);
    if (y.length < sr * 0.1) throw new Error("That sound is too short. Try at least half a second.");
    progress("Running the FFT");
    const { mag, phase, frames } = stft(y);
    const binHz = sr / N_FFT;
    const audible = audibleFrames(y, frames);
    progress("Finding the pitch");
    const pitch = estimatePitch(y, sr, frames, audible);
    const steady = steadyFrames(audible, sr);
    PARTIALS = pitch ? Math.max(64, Math.min(128, Math.ceil(Math.min(MAX_FREQ, 0.45 * sr) / pitch.f0))) : 64;
    const P = PARTIALS;
    let f0, track, B = 0, model, h = null, harmonic = false;
    if (pitch) {
      ({ f0, track } = pitch);
      progress("Measuring the stretch");
      const early = steady.slice(0, Math.max(4, Math.floor((0.5 * sr) / HOP)));
      B = estimateInharmonicity(mag, binHz, f0, early).B;
      if (B >= 0.01) B = 0;
      model = modelRatios(P + 1, B);
      const hm = harmonicity(mag, binHz, f0, B, steady);
      // harmonic unless the clear peaks mostly miss the harmonic series (bells, glass)
      harmonic = hm.harmonic >= 0.97 || hm.prominent < 0.2;
    }
    if (harmonic) {
      progress(`Tracking ${P} partials`);
      h = trackHarmonics(mag, frames, binHz, f0, track, model, null);
      const refined = refineTrack(h.amps, h.freqs, model, track, frames);
      const aud = [];
      for (let t = 0; t < frames; t++) if (audible[t]) aud.push(t);
      track = refined;
      if (aud.length) f0 = median(aud.map((t) => track[t]));
      progress(`Tracking ${P} partials (second pass)`);
      h = trackHarmonics(mag, frames, binHz, f0, track, model, phase);
      h = { amps: h.peak, freqs: h.freqs, phase: h.phase };
      dropBlips(h.amps, P, frames, audible);
    } else {
      progress("Tracking partials");
      h = trackPeaks(mag, phase, frames, binHz, audible);
      if (!h.tracks) throw new Error("Couldn't find any partials in that sound.");
      // reference pitch: the detected pitch if there is one, else the strongest partial
      f0 = pitch ? pitch.f0 : h.strongest;
      B = 0;
    }
    for (let t = 0; t < frames; t++) if (!audible[t]) for (let k = 0; k < P; k++) h.amps[t * P + k] = 0;

    progress("Subtracting the sines");
    let sines = synthSines(y.length, frames, h.amps, h.freqs, h.phase, sr);
    let res = new Float32Array(y.length);
    for (let i = 0; i < y.length; i++) res[i] = y[i] - sines[i];
    if (harmonic) {
      // Steady peaks left in the residual that aren't harmonics (a second string, a body
      // resonance) take the partial slots nothing else uses, then the sines are subtracted again.
      progress("Looking for extra partials");
      const rs = stft(res);
      const ex = trackPeaks(rs.mag, rs.phase, frames, binHz, audible);
      const colE = (a, k) => { let e = 0, n = 0; for (let t = 0; t < frames; t++) { const v = a[t * P + k]; e += v * v; if (v > 0) n++; } return [e, n]; };
      let total = 0;
      for (let k = 0; k < P; k++) total += colE(h.amps, k)[0];
      const free = [];
      for (let k = P - 1; k >= 0; k--) if (colE(h.amps, k)[0] < 1e-6 * total) free.push(k);
      const extras = [];
      for (let j = 0; j < ex.tracks; j++) { const [e, n] = colE(ex.amps, j); if (n >= 15 && e > 0.005 * total) extras.push([e, j]); }
      extras.sort((a, b) => b[0] - a[0]);
      let added = 0;
      h.extraSlots = [];
      for (const [, j] of extras) {
        const k = free.shift();
        if (k === undefined) break;
        h.extraSlots.push(k);
        for (let t = 0; t < frames; t++) { h.amps[t * P + k] = ex.amps[t * P + j]; h.freqs[t * P + k] = ex.freqs[t * P + j]; h.phase[t * P + k] = ex.phase[t * P + j]; }
        added++;
      }
      if (added) {
        sines = synthSines(y.length, frames, h.amps, h.freqs, h.phase, sr);
        for (let i = 0; i < y.length; i++) res[i] = y[i] - sines[i];
      }
      h.extra = added;
    }
    let ey = 0, er = 0;
    for (let i = 0; i < y.length; i++) { ey += y[i] * y[i]; er += res[i] * res[i]; }
    const pulse = harmonic ? noisePulse(res, partialPhase(0, y.length, frames, h.amps, h.freqs, h.phase, sr), steady, frames) : null;

    progress("Building the instrument");
    const rows = Math.ceil(((y.length / sr) * 1000) / ROW_MS);
    const perRow = ((ROW_MS / 1000) * sr) / HOP;
    const table = downsample(h.amps, frames, rows, perRow);
    let tmax = 0;
    for (let i = 0; i < table.length; i++) if (table[i] > tmax) tmax = table[i];
    if (!(tmax > 0)) tmax = 1;
    const amps = new Float32Array(rows * P);
    for (let i = 0; i < table.length; i++) amps[i] = table[i] / tmax;
    // frequency ratios to f0, loudness-weighted; quiet cells take the partial's typical ratio
    const wf = new Float64Array(frames * P);
    for (let i = 0; i < wf.length; i++) wf[i] = (h.freqs[i] / f0) * h.amps[i];
    const weighted = downsample(wf, frames, rows, perRow);
    const typical = new Float64Array(P);
    for (let k = 0; k < P; k++) {
      let s = 0, w = 0;
      for (let t = 0; t < frames; t++) { const a = h.amps[t * P + k]; s += (h.freqs[t * P + k] / f0) * a; w += a; }
      typical[k] = w > 0 ? s / w : harmonic ? model[k] : (h.freqs[k] || (k + 1) * f0) / f0;
    }
    const ratios = new Float32Array(rows * P);
    for (let r = 0; r < rows; r++) for (let k = 0; k < P; k++) {
      const i = r * P + k;
      ratios[i] = table[i] > 1e-4 * tmax ? weighted[i] / table[i] : typical[k];
    }

    // Playback locks harmonics to the fundamental so the way they line up never drifts: exact
    // multiples, or the stiff-string stretch where it is real (B above 5e-5, as on a piano; smaller
    // fits are measurement noise). Extra non-harmonic partials (0) keep their own frequencies.
    let lockRatios = null;
    if (harmonic) {
      const extra = new Set(h.extraSlots || []), Bl = B > 5e-5 ? B : 0;
      lockRatios = Array.from({ length: P }, (_, k) => (extra.has(k) ? 0 : +(((k + 1) * Math.sqrt(1 + Bl * (k + 1) ** 2)) / Math.sqrt(1 + Bl)).toFixed(6)));
    }

    progress("Measuring the residual");
    const tLen = detectTransient(res, sr);
    const rm = residualModel(res, sr, rows, amps, ratios, f0, harmonic);
    // during the attack clip the residual model fades in, so the two don't overlap
    const fadeRows = 2, clipRows = tLen / ((ROW_MS / 1000) * sr);
    for (let r = 0; r < rows && r < clipRows; r++) {
      const g = Math.max(0, Math.min(1, (r - (clipRows - fadeRows)) / fadeRows));
      for (let i = 0; i < RES_BANDS; i++) rm.floor[r * RES_BANDS + i] *= g;
      for (let k = 0; k < P; k++) rm.pnoise[r * P + k] *= g;
    }
    for (let i = 0; i < rm.floor.length; i++) rm.floor[i] /= tmax;
    for (let i = 0; i < rm.pnoise.length; i++) rm.pnoise[i] /= tmax;
    let transient = null;
    if (tLen) {
      const data = new Float32Array(tLen), fade = Math.min(tLen >> 1, Math.round(0.008 * sr));
      for (let i = 0; i < tLen; i++) {
        const g = i >= tLen - fade ? 0.5 + 0.5 * Math.cos((Math.PI * (i - (tLen - fade))) / fade) : 1;
        data[i] = (res[i] / tmax) * g;
      }
      transient = { data, sr };
    }

    // ---------- stereo image ----------
    // Each partial gets an in-phase left/right balance a from its average level in each channel
    // (left = (1 + a) mid, right = (1 - a) mid), plus a spread d: how much of it is in the side
    // channel beyond that balance (phase differences that shift as strings beat and the room
    // responds). Playback keeps that part tonal, as a copy of the partial whose phase drifts slowly.
    // The side noise is only what's left between the partials.
    let stereo = null;
    if (side) {
      progress("Measuring the stereo image");
      const ss = stft(side);
      const eL = new Float64Array(P), eR = new Float64Array(P), eM = new Float64Array(P), eS = new Float64Array(P);
      for (let t = 0; t < frames; t++) for (let k = 0; k < P; k++) {
        if (!h.amps[t * P + k]) continue;
        const b = Math.round(h.freqs[t * P + k] / binHz);
        if (b < 1 || b >= BINS) continue;
        const o = t * BINS + b, mr = mag[o] * Math.cos(phase[o]), mi = mag[o] * Math.sin(phase[o]);
        const sr2 = ss.mag[o] * Math.cos(ss.phase[o]), si = ss.mag[o] * Math.sin(ss.phase[o]);
        eL[k] += (mr + sr2) ** 2 + (mi + si) ** 2; eR[k] += (mr - sr2) ** 2 + (mi - si) ** 2;
        eM[k] += mr * mr + mi * mi; eS[k] += sr2 * sr2 + si * si;
      }
      const c = new Array(2 * P).fill(0);
      const sAmps = new Float64Array(frames * P), sPhase = new Float64Array(frames * P);
      for (let k = 0; k < P; k++) {
        if (!(eL[k] + eR[k] > 0)) continue;
        const l = Math.sqrt(eL[k]), r = Math.sqrt(eR[k]);
        const a = Math.max(-0.9, Math.min(0.9, (l - r) / (l + r)));
        c[k] = +a.toFixed(4);
        c[P + k] = eM[k] > 0 ? +Math.min(1.5, Math.sqrt(Math.max(0, eS[k] / eM[k] - a * a))).toFixed(4) : 0;
        for (let t = 0; t < frames; t++) { sAmps[t * P + k] = h.amps[t * P + k] * Math.abs(a); sPhase[t * P + k] = h.phase[t * P + k] + (a < 0 ? Math.PI : 0); }
      }
      const sSines = synthSines(side.length, frames, sAmps, h.freqs, sPhase, sr);
      const sres = new Float32Array(side.length);
      for (let i = 0; i < side.length; i++) sres[i] = side[i] - sSines[i];
      const srm = residualModel(sres, sr, rows, amps, ratios, f0, harmonic);
      for (let r = 0; r < rows && r < clipRows; r++) {
        const g = Math.max(0, Math.min(1, (r - (clipRows - fadeRows)) / fadeRows));
        for (let i = 0; i < RES_BANDS; i++) srm.floor[r * RES_BANDS + i] *= g;
        for (let k = 0; k < P; k++) srm.pnoise[r * P + k] *= g;
      }
      for (let i = 0; i < srm.floor.length; i++) srm.floor[i] /= tmax;
      for (let i = 0; i < srm.pnoise.length; i++) srm.pnoise[i] /= tmax;
      let sideTransient = null;
      if (tLen) {
        const data = new Float32Array(tLen), fade = Math.min(tLen >> 1, Math.round(0.008 * sr));
        for (let i = 0; i < tLen; i++) data[i] = ((sres[i] || 0) / tmax) * (i >= tLen - fade ? 0.5 + 0.5 * Math.cos((Math.PI * (i - (tLen - fade))) / fade) : 1);
        sideTransient = { data, sr };
      }
      // the side noise near the partials is the spread, now played as tones: not noise too
      srm.pnoise.fill(0);
      stereo = { c, spread: true, side: srm.floor, sidePnoise: srm.pnoise, sideTransient };
    }

    let peakRms = 0;
    for (let r = 0; r < rows; r++) {
      let s = 0;
      for (let k = 0; k < P; k++) s += amps[r * P + k] ** 2;
      peakRms = Math.max(peakRms, Math.sqrt(s / 2));
    }
    const root = Math.round(69 + 12 * Math.log2(f0 / 440));
    const loop = findLoop(amps, rows);
    const align = phaseAlignment(h.amps, h.freqs, h.phase, steady, !!loop);
    return {
      model: 2, harmonic, f0, root, B, rows, partials: P, rowMs: ROW_MS,
      gain: 0.25 / Math.max(peakRms, 1e-9),
      level: +(20 * Math.log10(Math.max(peakRms * tmax, 1e-9))).toFixed(2),
      loop,
      amps, ratios,
      resid: rm.floor, residBands: RES_BANDS, residEdges: rm.edges, pnoise: rm.pnoise, pspread: rm.spread,
      transient,
      align, pulse, lockRatios, stereo,
      spec: spectrogram(mag, frames, binHz, f0),
      sineShare: ey > 0 ? 1 - er / ey : 0,
      extraPartials: h.extra || 0,
      extraSlots: h.extraSlots || [],
      residual: res,
    };
  }

  root.AdditiveAnalyzer = { analyze, synthSines, N_FFT, HOP, PARTIALS, ROW_MS, RES_BANDS };
})(typeof self !== "undefined" ? self : globalThis);
