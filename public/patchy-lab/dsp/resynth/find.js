// Where the sound in a recording starts and ends, and the notes in it: the website's own steps, as they were in its window's
// script, but for the length of the window, which follows the rate (dsp/modules/resynth/find.cpp has them for the app).
// Loudness envelope for trimming and note detection: the take high-passed at 60 Hz (so rumble
// and DC don't count), RMS over 10 ms windows every 5 ms, in dB; plus the background level
// (the quietest 5%, but never closer than 25 dB to the loudest moment).
function envelope(mono, sr) {
  const hop = Math.max(1, Math.round(0.005 * sr)), win = 2 * hop, a = 1 / (1 + (2 * Math.PI * 60) / sr);
  const hp = new Float32Array(mono.length);
  for (let i = 1; i < mono.length; i++) hp[i] = a * (hp[i - 1] + mono[i] - mono[i - 1]);
  const n = Math.max(0, Math.floor((mono.length - win) / hop) + 1), db = new Float32Array(n);
  for (let j = 0; j < n; j++) { let s = 0; for (let i = j * hop; i < j * hop + win; i++) s += hp[i] * hp[i]; db[j] = 10 * Math.log10(s / win + 1e-12); }
  const sorted = Float32Array.from(db).sort(), peak = sorted[n - 1] ?? -120;
  return { db, hp, hop, n, peak, floor: Math.min(sorted[Math.floor(n * 0.05)] ?? -120, peak - 25) };
}
// Where the sound starts and ends. Start: the first moment 15 dB over the background that lasts
// at least 30 ms (so a click from pressing Rec doesn't count), stepped back to where it first
// rose 6 dB over the background (soft attacks), minus 5 ms. End: after the last moment 10 dB
// over the background, the decay is followed until it is within 4 dB of it, plus 50 ms.
function autoTrim(mono, sr) {
  const E = envelope(mono, sr), { db, n, hop, floor, peak } = E;
  if (n < 10) return [0, mono.length];
  // sustained: at least 5 of the next 6 frames (30 ms) loud, so a loud click can't carry it
  const on = Math.min(floor + 15, peak - 6), held = (j) => { let c = 0; for (let i = j; i < Math.min(n, j + 6); i++) if (db[i] >= on - 6) c++; return c >= 5; };
  let a = 0;
  while (a < n && !(db[a] >= on && held(a))) a++;
  if (a >= n) return [0, mono.length];
  while (a > 0 && db[a - 1] > floor + 6 && db[a - 1] < db[a] + 1) a--;
  let b = n - 1;
  while (b > a && db[b] < floor + 10) b--;
  while (b < n - 1 && db[b + 1] > floor + 4) b++;
  return [Math.max(0, a * hop - Math.round(0.005 * sr)), Math.min(mono.length, (b + 10) * hop + 2 * hop)];
}
// Notes in a take: onsets from a jump in loudness (8 dB within 50 ms, after a dip) or from new
// spectral content with no gap (spectral flux, for legato changes of pitch). Each note runs to
// the next onset or until it decays to 6 dB over the background. Notes under 150 ms are dropped.
function findNotes(mono, sr) {
  const E = envelope(mono, sr), { db, hp, hop, floor } = E;
  const N = 1024 * Math.max(1, 2 ** Math.floor(Math.log2(sr / 48000) + 0.5)), whole = (1000 * 1024) / N, step = 4 * hop, // about 21 ms at any rate, and as loud (as in find.cpp)
     frames = Math.floor((hp.length - N) / step);
  if (frames < 4) return [];
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const kmax = Math.min(N / 2, Math.round((8000 * N) / sr));
  let prev = new Float32Array(kmax);
  const flux = new Float32Array(frames), re = new Float64Array(N), im = new Float64Array(N);
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < N; i++) { re[i] = hp[t * step + i] * win[i]; im[i] = 0; }
    fftInPlace(re, im);
    const cur = new Float32Array(kmax);
    let f = 0;
    for (let k = 1; k < kmax; k++) { cur[k] = Math.log1p(whole * Math.hypot(re[k], im[k])); f += Math.max(0, cur[k] - prev[k]); }
    flux[t] = t ? f : 0;
    prev = cur;
  }
  const dbAt = (t) => db[Math.min(db.length - 1, Math.round((t * step + N / 2) / hop))] ?? -120;
  const onsets = [];
  for (let t = 2; t < frames - 1; t++) {
    if (dbAt(t) < floor + 15) continue;
    // local flux peak clearly above its neighbourhood
    let lo = Infinity, sum = 0, c = 0;
    for (let j = Math.max(0, t - 12); j < Math.min(frames, t + 12); j++) { sum += flux[j]; c++; lo = Math.min(lo, flux[j]); }
    const fluxHit = flux[t] > flux[t - 1] && flux[t] >= flux[t + 1] && flux[t] > 2.2 * (sum / c) && flux[t] > 1.5 * lo + 1;
    // loudness jump after a dip
    const now = dbAt(t), before = Math.min(dbAt(t - 1), dbAt(t - 2));
    const jump = now - before > 8 / 3 && now - Math.min(...[3, 4, 5].map((d) => dbAt(Math.max(0, t - d)))) > 8;
    if (fluxHit || jump) onsets.push(t);
  }
  const merged = [];
  for (const t of onsets) if (!merged.length || (t - merged[merged.length - 1]) * step > 0.12 * sr) merged.push(t);
  const notes = [];
  merged.forEach((t, i) => {
    let s = Math.max(0, t * step + N / 2 - Math.round(0.03 * sr));
    const next = i + 1 < merged.length ? merged[i + 1] * step + N / 2 - Math.round(0.03 * sr) : hp.length;
    let j = Math.round(s / hop) + 4, peakDb = -120;
    while (j < db.length && j * hop < next) { peakDb = Math.max(peakDb, db[j]); if (db[j] < floor + 6 && j * hop > s + 0.1 * sr) break; j++; }
    const e = Math.min(next, j * hop + Math.round(0.05 * sr));
    if (e - s >= 0.15 * sr && peakDb > floor + 18) notes.push([s, e]);
  });
  return notes;
}
function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nc = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nc;
      }
    }
  }
}
