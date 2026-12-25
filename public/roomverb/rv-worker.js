// Roomverb's acoustics, off the main thread.
// Early part: image sources off the walls (floor plan, any polygon), floor and ceiling, traced to
// each of two microphones, each reflection carrying per-band losses (materials, air absorption)
// and the microphone's directivity. Late part: noise shaped in time and frequency to decay at the
// room's per-band reverberation time (Eyring, with air absorption), starting where the image
// sources stop being complete, at the energy they had there. 8 octave bands, 63 Hz to 8 kHz.
"use strict";
const BANDS = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
// absorption coefficients per octave band
const MATERIALS = {
  Concrete: [0.01, 0.01, 0.01, 0.02, 0.02, 0.02, 0.03, 0.03],
  Brick: [0.03, 0.03, 0.03, 0.03, 0.04, 0.05, 0.07, 0.07],
  Stone: [0.02, 0.02, 0.02, 0.03, 0.04, 0.05, 0.05, 0.05],
  Tile: [0.01, 0.01, 0.01, 0.01, 0.02, 0.02, 0.02, 0.02],
  Metal: [0.04, 0.04, 0.03, 0.02, 0.02, 0.02, 0.02, 0.02],
  Plaster: [0.15, 0.14, 0.1, 0.06, 0.05, 0.04, 0.03, 0.03],
  Drywall: [0.3, 0.29, 0.1, 0.05, 0.04, 0.07, 0.09, 0.09],
  Wood: [0.18, 0.15, 0.11, 0.1, 0.07, 0.06, 0.07, 0.07],
  Glass: [0.25, 0.18, 0.06, 0.04, 0.03, 0.02, 0.02, 0.02],
  Carpet: [0.05, 0.08, 0.24, 0.57, 0.69, 0.71, 0.73, 0.73],
  Curtains: [0.05, 0.07, 0.31, 0.49, 0.75, 0.7, 0.6, 0.6],
  "Acoustic panels": [0.15, 0.25, 0.6, 0.9, 0.95, 0.95, 0.9, 0.85],
};
// furniture and people: absorption per square metre of the floor they cover
const FURNISH = [0.2, 0.3, 0.4, 0.5, 0.55, 0.6, 0.6, 0.6];
// air absorption at 20 C, 50% humidity (ISO 9613-1), dB per km
const AIR_DB_KM = [0.1, 0.4, 1.1, 1.9, 3.7, 9.7, 32.8, 117];
const C = 343;

// ---------- FFT (in place, radix 2) ----------
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = ((inv ? 2 : -2) * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < h; j++) {
        const k = i + j + h, vr = re[k] * cr - im[k] * ci, vi = re[k] * ci + im[k] * cr;
        re[k] = re[i + j] - vr; im[k] = im[i + j] - vi; re[i + j] += vr; im[i + j] += vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const pow2 = (n) => 1 << Math.ceil(Math.log2(Math.max(2, n)));

// band weights for an FFT bin: smooth crossovers on a log-frequency scale that add up to exactly 1
function bandMasks(N, sr) {
  const masks = BANDS.map(() => new Float32Array(N / 2 + 1));
  for (let k = 0; k <= N / 2; k++) {
    const f = Math.max(1, (k * sr) / N), x = Math.log2(f / BANDS[0]);
    if (x <= 0) { masks[0][k] = 1; continue; }
    if (x >= BANDS.length - 1) { masks[BANDS.length - 1][k] = 1; continue; }
    const b = Math.floor(x), u = x - b, w = Math.cos((Math.PI / 2) * u) ** 2;
    masks[b][k] = w; masks[b + 1][k] = 1 - w;
  }
  return masks;
}

// ---------- geometry ----------
const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a) / 2; };
const perim = (p) => p.reduce((s, q, i) => s + Math.hypot(p[(i + 1) % p.length][0] - q[0], p[(i + 1) % p.length][1] - q[1]), 0);
function mirror(pt, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / L;
  return [2 * (a[0] + t * dx) - pt[0], 2 * (a[1] + t * dy) - pt[1]];
}
function cross(p, q, a, b) {
  const rx = q[0] - p[0], ry = q[1] - p[1], sx = b[0] - a[0], sy = b[1] - a[1], den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den, u = ((a[0] - p[0]) * ry - (a[1] - p[1]) * rx) / den;
  return t > 1e-7 && t < 1 - 1e-7 && u >= -1e-9 && u <= 1 + 1e-9 ? [p[0] + t * rx, p[1] + t * ry] : null;
}
// all image sources up to order N (positions don't depend on the receiver)
function imageTree(pts, S, N, cap) {
  const walls = pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
  const all = [{ img: S, seq: [], parent: null }];
  let gen = [all[0]];
  for (let o = 1; o <= N && all.length < cap; o++) {
    const next = [];
    for (const g of gen) for (let w = 0; w < walls.length; w++) {
      if (g.seq.length && g.seq[g.seq.length - 1] === w) continue;
      const n = { img: mirror(g.img, walls[w][0], walls[w][1]), seq: [...g.seq, w], parent: g };
      next.push(n);
    }
    all.push(...next); gen = next;
  }
  return { all, walls };
}
// is the image's path valid for this receiver? returns the bounce points (receiver first) or null
function trace(node, walls, R) {
  const path = [R];
  let cur = R;
  for (let k = node.seq.length - 1, nd = node; k >= 0; k--, nd = nd.parent) {
    const [a, b] = walls[node.seq[k]], hit = cross(cur, nd.img, a, b);
    if (!hit) return null;
    path.push(hit); cur = hit;
  }
  return path;
}

// ---------- the room ----------
function reverbTimes(r) {
  const A = area(r.pts), V = A * r.h, Sw = perim(r.pts) * r.h, S = Sw + 2 * A;
  return BANDS.map((_, b) => {
    const Aeq = Sw * MATERIALS[r.walls][b] + A * MATERIALS[r.floor][b] + A * MATERIALS[r.ceiling][b] + (r.furn / 100) * A * FURNISH[b];
    const abar = Math.min(0.95, Aeq / S), m = AIR_DB_KM[b] / 1000 / 4.343;
    return Math.min(14, (0.161 * V) / (-S * Math.log(1 - abar) + 4 * m * V));
  });
}

function compute({ room, src, lis, mic, sr, id }) {
  const T = reverbTimes(room), H = room.h, zS = 1.5, zR = 1.6;
  const facing = Math.atan2(src[1] - lis[1], src[0] - lis[0]);
  const left = [Math.sin(facing), -Math.cos(facing)];
  // two microphones: ORTF (cardioids 17 cm apart, 110 degrees) or a wide spaced pair of omnis
  const spacing = mic === "ab" ? 0.6 : 0.17, ang = mic === "ab" ? 0 : (55 * Math.PI) / 180;
  const mics = [
    { pos: [lis[0] + (left[0] * spacing) / 2, lis[1] + (left[1] * spacing) / 2], axis: facing - ang, card: mic !== "ab" },
    { pos: [lis[0] - (left[0] * spacing) / 2, lis[1] - (left[1] * spacing) / 2], axis: facing + ang, card: mic !== "ab" },
  ];
  const nWalls = room.pts.length, N2 = nWalls <= 4 ? 5 : nWalls <= 6 ? 4 : nWalls <= 8 ? 3 : 3, Nz = 3, Ntot = N2 + 2;
  const { all, walls } = imageTree(room.pts, src, N2, 40000);
  const zImgs = [];
  for (let m = -Nz; m <= Nz; m++) {
    zImgs.push({ z: 2 * m * H + zS, fl: Math.abs(m), ce: Math.abs(m) });
    zImgs.push({ z: 2 * m * H - zS, fl: m >= 1 ? m - 1 : 1 - m, ce: m >= 1 ? m : -m });
  }
  const rw = BANDS.map((_, b) => Math.sqrt(1 - MATERIALS[room.walls][b])), rf = BANDS.map((_, b) => Math.sqrt(1 - MATERIALS[room.floor][b])), rc = BANDS.map((_, b) => Math.sqrt(1 - MATERIALS[room.ceiling][b]));
  const air = AIR_DB_KM.map((d) => d / 1000 / 20); // dB per metre, pressure

  // reflections for each mic
  const refl = mics.map(() => []);
  let tComplete = Infinity, tMaxRefl = 0, paths = [];
  mics.forEach((M, c) => {
    for (const node of all) {
      const p = trace(node, walls, M.pos);
      if (!p) continue;
      if (c === 0 && node.seq.length >= 1 && node.seq.length <= 2) paths.push(p.slice().reverse());
      const nw = node.seq.length, dx = node.img[0] - M.pos[0], dy = node.img[1] - M.pos[1], d2 = Math.hypot(dx, dy);
      for (const zi of zImgs) {
        const order = nw + zi.fl + zi.ce;
        if (order > Ntot) continue;
        const dz = zi.z - zR, d = Math.hypot(d2, dz), t = d / C;
        // the first time a reflection of the highest order arrives: beyond it the set is incomplete
        if (order === Ntot && c === 0) tComplete = Math.min(tComplete, t);
        tMaxRefl = Math.max(tMaxRefl, t);
        let g = 1 / Math.max(d, 0.2);
        if (M.card) { const cosA = (dx * Math.cos(M.axis) + dy * Math.sin(M.axis)) / d; g *= 0.5 + 0.5 * cosA; }
        const gains = new Float32Array(BANDS.length);
        for (let b = 0; b < BANDS.length; b++) gains[b] = g * rw[b] ** nw * rf[b] ** zi.fl * rc[b] ** zi.ce * Math.pow(10, -air[b] * d);
        refl[c].push({ t, gains });
      }
    }
  });
  const tMix = Math.max(0.012, Math.min(0.35, (Number.isFinite(tComplete) ? tComplete : tMaxRefl) * 0.9));
  const len = Math.min(Math.round(sr * Math.min(10, tMix + Math.max(...T) * 1.05 + 0.05)), sr * 10);

  // ----- early part: per-band impulse trains, filtered and summed in the frequency domain -----
  const xfade = Math.round(0.012 * sr), iMix = Math.round(tMix * sr);
  const Ne = pow2(iMix + xfade + 512), masksE = bandMasks(Ne, sr);
  const early = mics.map((_, c) => {
    const accRe = new Float64Array(Ne), accIm = new Float64Array(Ne);
    for (let b = 0; b < BANDS.length; b++) {
      const re = new Float64Array(Ne), im = new Float64Array(Ne);
      for (const r of refl[c]) {
        const x = r.t * sr; if (x >= Ne - 2) continue;
        const i = Math.floor(x), fr = x - i;
        re[i] += r.gains[b] * (1 - fr); re[i + 1] += r.gains[b] * fr;
      }
      fft(re, im, false);
      const mk = masksE[b];
      for (let k = 0; k <= Ne / 2; k++) { accRe[k] += re[k] * mk[k]; accIm[k] += im[k] * mk[k]; }
    }
    for (let k = 1; k < Ne / 2; k++) { accRe[Ne - k] = accRe[k]; accIm[Ne - k] = -accIm[k]; }
    fft(accRe, accIm, true);
    return accRe;
  });

  // energy the reflections carry per band just before the mixing time (per sample)
  // (at least the last 12 reflections before it, so a sparse moment doesn't leave the tail silent)
  const Eb = mics.map((_, c) => {
    const before = refl[c].filter((r) => r.t <= tMix).sort((a, b) => a.t - b.t);
    let from = tMix - Math.max(0.01, tMix * 0.3);
    if (before.filter((r) => r.t > from).length < 12 && before.length) from = before[Math.max(0, before.length - 12)].t - 1e-4;
    const span = Math.max(0.002, tMix - from);
    return BANDS.map((_, b) => { let e = 0; for (const r of before) if (r.t > from) e += r.gains[b] ** 2; return e / (span * sr); });
  });

  // ----- late part: STFT synthesis of noise with the decay of each band -----
  // sine window at half overlap: the squared windows add to exactly 1, so the noise level stays steady
  const F = 1024, hop = 512, masksT = bandMasks(F, sr), win2 = new Float32Array(F);
  for (let i = 0; i < F; i++) win2[i] = Math.sin((Math.PI * (i + 0.5)) / F);
  // Hann analysis-free synthesis: output variance per unit bin magnitude (for a flat spectrum)
  const olaGain = (() => { let s = 0; for (let i = 0; i < F; i++) s += win2[i] * win2[i]; return s / hop; })();
  const tail = [new Float32Array(len + F), new Float32Array(len + F)];
  let seed = 0x9e3779b9 ^ (id * 2654435761);
  // unit-variance random values (uniform: after summing hundreds of bins it is indistinguishable from Gaussian noise)
  const gauss = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (((seed >>> 0) / 4294967296) * 2 - 1) * 1.7320508; };
  // coherence between the two mics in a diffuse field (lower for angled cardioids)
  const coh = new Float32Array(F / 2 + 1);
  for (let k = 0; k <= F / 2; k++) { const kd = (2 * Math.PI * ((k * sr) / F) * spacing) / C; coh[k] = (kd < 1e-6 ? 1 : Math.sin(kd) / kd) * (mic === "ab" ? 1 : 0.65); }
  const reA = new Float64Array(F), imA = new Float64Array(F), reB = new Float64Array(F), imB = new Float64Array(F);
  const decay = T.map((t) => 6.91 / t);
  for (let f0 = Math.max(0, iMix - xfade - F); f0 < len; f0 += hop) {
    const tc = (f0 + F / 2) / sr, dt = tc - tMix;
    const mag = [0, 1].map((c) => BANDS.map((_, b) => Math.sqrt(Eb[c][b] / olaGain) * Math.exp(-decay[b] * Math.max(0, dt))));
    for (let k = 0; k <= F / 2; k++) {
      let ma = 0, mb = 0; for (let b = 0; b < BANDS.length; b++) { ma += masksT[b][k] * mag[0][b]; mb += masksT[b][k] * mag[1][b]; }
      const g1r = gauss(), g1i = gauss(), g2r = gauss(), g2i = gauss(), y = coh[k], s = Math.sqrt(Math.max(0, 1 - y * y));
      reA[k] = ma * g1r * Math.SQRT1_2; imA[k] = ma * g1i * Math.SQRT1_2;
      reB[k] = mb * (y * g1r + s * g2r) * Math.SQRT1_2; imB[k] = mb * (y * g1i + s * g2i) * Math.SQRT1_2;
      if (k === 0 || k === F / 2) { imA[k] = 0; imB[k] = 0; }
    }
    for (let k = 1; k < F / 2; k++) { reA[F - k] = reA[k]; imA[F - k] = -imA[k]; reB[F - k] = reB[k]; imB[F - k] = -imB[k]; }
    fft(reA, imA, true); fft(reB, imB, true);
    for (let i = 0; i < F; i++) { tail[0][f0 + i] += reA[i] * F * win2[i] / Math.sqrt(F); tail[1][f0 + i] += reB[i] * F * win2[i] / Math.sqrt(F); }
  }

  // ----- join: early up to the mixing time, crossfading (equal power) into the tail -----
  const out = [new Float32Array(len), new Float32Array(len)];
  for (let c = 0; c < 2; c++) {
    const e = early[c], tl = tail[c], o = out[c];
    for (let i = 0; i < len; i++) {
      const u = Math.min(1, Math.max(0, (i - (iMix - xfade)) / (2 * xfade)));
      const ge = Math.cos((Math.PI / 2) * u), gt = Math.sin((Math.PI / 2) * u);
      o[i] = (i < e.length ? e[i] * ge : 0) + tl[i] * gt;
    }
  }
  let pk = 0; for (const o of out) for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(o[i]));
  if (pk > 0) for (const o of out) for (let i = 0; i < len; i++) o[i] *= 0.9 / pk;
  return { id, sr, L: out[0], R: out[1], T, tMix, paths: paths.slice(0, 400), mics: mics.map((m) => ({ pos: m.pos, axis: m.axis, card: m.card })), nRefl: refl[0].length };
}

self.onmessage = (e) => {
  const r = compute(e.data);
  self.postMessage(r, [r.L.buffer, r.R.buffer]);
};
