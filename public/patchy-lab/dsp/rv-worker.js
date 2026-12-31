// Roomverb's acoustics, off the main thread.
// Mirror reflections: image sources off the walls (floor plan, any polygon), floor and ceiling, traced to each of two
// microphones (paths through a wall dropped), each carrying per-band losses (materials, air absorption, the share a
// surface scatters) and the microphone's directivity. Scattered sound and the decay: ray traced in 3D (rays scatter
// off rough surfaces, Lambert), the energy that reaches the listener shaping noise in time and per band. Sound bending
// round object edges and inside corners: Maekawa diffraction. The Head mics use measured ears (MIT KEMAR) for the
// direct sound and the first bounces. Below about 250 Hz in small and medium rooms, a wave simulation (3D finite
// differences) replaces the rays, so the room's modes are there. 8 octave bands, 63 Hz to 8 kHz.
// Each wall has its own material. Objects in the room (a footprint, a height, a material) take part:
// they absorb (the decay), block the paths behind them (more in the highs, as sound bends round them)
// and give first reflections off their faces. One speaker gives a stereo response (two mics); a stereo
// pair of speakers gives four (each speaker to each mic) for true-stereo convolution. The Head mics are
// binaural: two ears on a head facing the speakers, each echo shaded by the head (more in the highs on
// the far side) and a little duller from behind, so on headphones the room is all around you.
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

// ---------- objects: blocking and reflecting ----------
const mat = (m) => MATERIALS[m] || MATERIALS.Plaster;
const wallMat = (r, i) => (r.wallMats && r.wallMats[i]) || r.walls;
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const segX = (p, q, a, b) => { const d1 = orient(a, b, p), d2 = orient(a, b, q), d3 = orient(p, q, a), d4 = orient(p, q, b); return d1 * d2 < 0 && d3 * d4 < 0; };
const through = (p, q, poly) => { for (let i = 0; i < poly.length; i++) if (segX(p, q, poly[i], poly[(i + 1) % poly.length])) return true; return inside(poly, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); };
// the head: how much quieter the far side is per band (dB), and the outer ear's dulling from behind
const SHADOW = [0, 0.5, 1.2, 2.5, 4.5, 7, 10, 13], BEHIND = [0, 0, 0, 0.3, 0.8, 1.6, 3, 4.5];
function earBands(M, dx, dy) {
  const h = Math.hypot(dx, dy) || 1, cE = (dx * Math.cos(M.axis) + dy * Math.sin(M.axis)) / h, cF = (dx * Math.cos(M.face) + dy * Math.sin(M.face)) / h;
  const s = (1 - cE) / 2, bk = Math.max(0, -cF);
  return BANDS.map((_, b) => Math.pow(10, -(SHADOW[b] * s + BEHIND[b] * bk) / 20));
}
// how much a tall object lets through, per band (low frequencies bend round it)
const OBS = [0.72, 0.6, 0.46, 0.33, 0.23, 0.16, 0.11, 0.08];
function blocked(pts, objs, H, skip) {
  let m = null;
  for (let i = 0; i < pts.length - 1; i++) for (const o of objs) {
    if (o === skip || !through(pts[i], pts[i + 1], o.pts)) continue;
    const k = Math.min(1, Math.min(o.h, H) / 1.4) ** 1.5;
    m = m || new Float32Array(BANDS.length).fill(1);
    for (let b = 0; b < BANDS.length; b++) m[b] *= 1 - (1 - OBS[b]) * k;
  }
  return m;
}

// ---------- scattering: the share of what a surface reflects that goes off in all directions ----------
// rough surfaces and furniture scatter; smooth ones are mirrors. More so in the highs (the roughness is small
// next to a long wavelength). The image sources carry only the mirror part; the scattered part is ray traced.
const SCATTER = { Concrete: 0.05, Brick: 0.25, Stone: 0.3, Tile: 0.05, Metal: 0.05, Plaster: 0.05, Drywall: 0.05, Wood: 0.1, Glass: 0.03, Carpet: 0.2, Curtains: 0.4, "Acoustic panels": 0.35 };
const SB = [0.2, 0.3, 0.5, 0.8, 1, 1.15, 1.3, 1.4];
const scat = (m, extra = 0) => BANDS.map((_, b) => Math.min(0.9, ((SCATTER[m] ?? 0.1) + extra) * SB[b]));

// ---------- the head: measured ears (MIT Media Lab KEMAR, Bill Gardner and Keith Martin, 1994: the compact,
// diffuse-field equalised set, 368 directions); the direct sound and the first two bounces are filtered by the ears
// for the direction they arrive from, which gives front and back, up and down, as well as left and right ----------
let HRTF = null, hrtfP = null;
const hrirCache = {};
function loadHRTF() {
  return hrtfP || (hrtfP = fetch(new URL("kemar.bin" + self.location.search, self.location.href)).then((r) => r.arrayBuffer()).then((buf) => {
    const a = new Int16Array(buf), n = a[0], list = [];
    for (let i = 0, o = 1; i < n; i++, o += 258) {
      const L = new Float32Array(128), R = new Float32Array(128);
      for (let j = 0; j < 128; j++) { L[j] = a[o + 2 + 2 * j] / 32768; R[j] = a[o + 3 + 2 * j] / 32768; }
      list.push({ el: a[o], az: a[o + 1], L, R });
    }
    HRTF = list;
  }).catch(() => { HRTF = []; }));
}
// resampled to the context's rate (windowed sinc) and scaled to unit energy on average, once per rate
function hrirs(sr) {
  if (hrirCache[sr]) return hrirCache[sr];
  const k = sr / 44100, n = Math.ceil(128 * k) + 8, lp = Math.min(1, k);
  const rs = (x) => {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / k; let s = 0;
      for (let j = Math.max(0, Math.floor(t) - 8); j <= Math.min(127, Math.floor(t) + 8); j++) { const u = t - j, w = 0.5 + 0.5 * Math.cos((Math.PI * u) / 9); s += x[j] * (u === 0 ? lp : Math.sin(Math.PI * u * lp) / (Math.PI * u)) * w; }
      y[i] = s;
    }
    return y;
  };
  const set = HRTF.map((h) => ({ el: h.el, az: h.az, L: rs(h.L), R: rs(h.R) }));
  let e = 0; for (const h of set) for (let i = 0; i < n; i++) e += h.L[i] * h.L[i] + h.R[i] * h.R[i];
  const g = 1 / Math.sqrt(e / (2 * set.length || 1));
  for (const h of set) for (let i = 0; i < n; i++) { h.L[i] *= g; h.R[i] *= g; }
  return (hrirCache[sr] = set);
}
// the nearest measured direction (az in degrees, + to the right; the set holds the right side, the left is its mirror)
function hrirFor(set, az, el) {
  const left = az < 0, a = (Math.abs(az) * Math.PI) / 180, e = (el * Math.PI) / 180, se = Math.sin(e), ce = Math.cos(e);
  let best = set[0], bd = -2;
  for (const h of set) { const ha = (h.az * Math.PI) / 180, he = (h.el * Math.PI) / 180, c = se * Math.sin(he) + ce * Math.cos(he) * Math.cos(a - ha); if (c > bd) { bd = c; best = h; } }
  return left ? [best.R, best.L] : [best.L, best.R];
}

// ---------- diffraction: sound bending round an edge (Maekawa, per band, from the extra distance it travels) ----------
const maekawa = (delta) => BANDS.map((f) => { const N = (2 * Math.max(0, delta) * f) / C, A = Math.min(30, 10 * Math.log10(3 + 20 * N)); return Math.pow(10, -A / 20); });
const signedArea = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return a / 2; };
const roomWalls = (room) => room.pts.map((p, i) => [p, room.pts[(i + 1) % room.pts.length]]);
const clearOf = (pts, walls) => { for (let i = 0; i < pts.length - 1; i++) for (const [a, b] of walls) if (segX(pts[i], pts[i + 1], a, b)) return false; return true; };
// is the straight line from S to R blocked (by a wall, an inside corner, or an object taller than the line)?
function blockedLine(room, objs, S, zS, R, zR) {
  if (!clearOf([S, R], roomWalls(room))) return true;
  return objs.some((o) => Math.min(o.h, room.h) > Math.min(zS, zR) + 0.05 && through(S, R, o.pts));
}
// the paths round whatever blocks S to R: an object's two nearest corners and its top, the room's inside corners
function diffractPaths(room, objs, S, zS, R, zR) {
  const H = room.h, walls = roomWalls(room), out = [];
  const d2 = Math.hypot(R[0] - S[0], R[1] - S[1]), direct = Math.hypot(d2, zR - zS);
  const wallFree = (p, q) => clearOf([p, q], walls);
  const via = (v, z) => { const L = Math.hypot(v[0] - S[0], v[1] - S[1]) + Math.hypot(R[0] - v[0], R[1] - v[1]), len = Math.hypot(L, zR - zS); return { len, pt: v, z, gains: maekawa(len - direct) }; };
  if (!wallFree(S, R)) {
    // round the room's inside corners (an L-shaped room), from a point just inside each
    const n = room.pts.length, sa = signedArea(room.pts);
    room.pts.forEach((v, i) => {
      const a = room.pts[(i + n - 1) % n], b = room.pts[(i + 1) % n];
      if (orient(a, v, b) * sa >= 0) return;
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * 2 * Math.PI, q = [v[0] + Math.cos(ang) * 0.04, v[1] + Math.sin(ang) * 0.04];
        if (inside(room.pts, q[0], q[1]) && wallFree(S, q) && wallFree(q, R)) { out.push(via(q, (zS + zR) / 2)); break; }
      }
    });
  }
  for (const o of objs) {
    const h = Math.min(o.h, H);
    if (h <= Math.min(zS, zR) + 0.05 || !through(S, R, o.pts)) continue;
    const cx = o.pts.reduce((s, p) => s + p[0], 0) / o.pts.length, cy = o.pts.reduce((s, p) => s + p[1], 0) / o.pts.length;
    const sides = [];
    for (const v of o.pts) {
      const L = Math.hypot(v[0] - cx, v[1] - cy) || 1, q = [v[0] + ((v[0] - cx) / L) * 0.02, v[1] + ((v[1] - cy) / L) * 0.02];
      if (through(S, q, o.pts) || through(q, R, o.pts) || !wallFree(S, q) || !wallFree(q, R)) continue;
      sides.push(via(q, (zS + zR) / 2));
    }
    sides.sort((x, y) => x.len - y.len); out.push(...sides.slice(0, 2));
    if (h < H - 0.05) {
      // over the top: the line's way in and out of the footprint
      let t0 = 1, t1 = 0;
      for (let i = 0; i < o.pts.length; i++) { const a = o.pts[i], b = o.pts[(i + 1) % o.pts.length], rx = R[0] - S[0], ry = R[1] - S[1], sx = b[0] - a[0], sy = b[1] - a[1], den = rx * sy - ry * sx; if (Math.abs(den) < 1e-12) continue; const t = ((a[0] - S[0]) * sy - (a[1] - S[1]) * sx) / den, u = ((a[0] - S[0]) * ry - (a[1] - S[1]) * rx) / den; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) { t0 = Math.min(t0, t); t1 = Math.max(t1, t); } }
      if (t1 < t0) { t0 = 0.45; t1 = 0.55; }
      const len = Math.hypot(t0 * d2, h - zS) + (t1 - t0) * d2 + Math.hypot((1 - t1) * d2, h - zR);
      out.push({ len, pt: [S[0] + (R[0] - S[0]) * t1, S[1] + (R[1] - S[1]) * t1], z: h, gains: maekawa(len - direct) });
    }
  }
  return out;
}

// ---------- ray tracing: the scattered sound, and the real shape of the decay ----------
// Rays leave the speaker in every direction and bounce round the room in 3D (walls, floor, ceiling, the objects'
// sides and tops), losing energy to each surface (per band) and to the air; at each bounce a ray goes off in a
// random direction (Lambert) with the surface's scattering probability, otherwise as a mirror. A sphere round the
// listener counts the energy passing through it, in 2 ms bins: everything after the first bounce (tot) and what
// has been scattered at least once (dif). Scaled so a ray estimate equals the image sources' energy (1/d^2).
function traceRays(room, objs, S, zS, Rc, zR, tEnd, seed) {
  const H = room.h, V = Math.max(1, area(room.pts) * H), rs = Math.max(0.25, Math.min(2.5, 0.08 * Math.cbrt(V) + 0.1));
  const BIN = 0.002, nb = Math.ceil(tEnd / BIN) + 2, nB = BANDS.length;
  const tot = BANDS.map(() => new Float64Array(nb)), dif = BANDS.map(() => new Float64Array(nb));
  const surf = [];
  room.pts.forEach((p, i) => { const m = wallMat(room, i); surf.push({ k: 0, a: p, b: room.pts[(i + 1) % room.pts.length], h: H, al: mat(m), s: scat(m) }); });
  for (const o of objs) {
    const h = Math.min(o.h, H), al = mat(o.mat), s = scat(o.mat, 0.25);
    o.pts.forEach((p, i) => surf.push({ k: 0, a: p, b: o.pts[(i + 1) % o.pts.length], h, al, s }));
    if (h < H - 0.01) surf.push({ k: 2, z: h, poly: o.pts, al, s });
  }
  const flAl = BANDS.map((_, b) => Math.min(0.95, mat(room.floor)[b] + (room.furn / 100) * FURNISH[b]));
  const floorS = { al: flAl, s: scat(room.floor, (room.furn / 100) * 0.4) }, ceilS = { al: mat(room.ceiling), s: scat(room.ceiling) };
  for (const s of [floorS, ceilS, ...surf]) s.sm = s.s.reduce((a, b) => a + b, 0) / nB;
  let sd = seed >>> 0 || 1;
  const rnd = () => { sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5; return (sd >>> 0) / 4294967296; };
  const N = V > 3000 ? 3000 : 4000, Lmax = tEnd * C, airL = AIR_DB_KM.map((d) => (d / 1000 / 10) * Math.LN10); // energy loss to the air, per metre (applied where a ray is counted)
  const norm = (4 * Math.PI) / ((4 / 3) * Math.PI * rs * rs * rs) / N;
  const E = new Float64Array(nB);
  for (let r = 0; r < N; r++) {
    let dz = 2 * rnd() - 1; const ph = 2 * Math.PI * rnd(), rr = Math.sqrt(1 - dz * dz);
    let dx = rr * Math.cos(ph), dy = rr * Math.sin(ph), x = S[0], y = S[1], z = zS, path = 0, order = 0, diffuse = false;
    E.fill(1);
    while (path < Lmax) {
      let tb = Infinity, hit = null, nx = 0, ny = 0, nz = 0;
      for (const s of surf) {
        if (s.k === 0) {
          const ex = s.b[0] - s.a[0], ey = s.b[1] - s.a[1], den = dx * ey - dy * ex;
          if (den > -1e-12 && den < 1e-12) continue;
          const t = ((s.a[0] - x) * ey - (s.a[1] - y) * ex) / den;
          if (t <= 1e-6 || t >= tb) continue;
          const u = ((s.a[0] - x) * dy - (s.a[1] - y) * dx) / den;
          if (u < 0 || u > 1) continue;
          const zz = z + dz * t; if (zz < 0 || zz > s.h) continue;
          const L = Math.hypot(ex, ey); tb = t; hit = s; nx = -ey / L; ny = ex / L; nz = 0;
        } else if (dz < 0 && z > s.z) {
          const t = (s.z - z) / dz;
          if (t > 1e-6 && t < tb && inside(s.poly, x + dx * t, y + dy * t)) { tb = t; hit = s; nx = 0; ny = 0; nz = 1; }
        }
      }
      if (dz < 0) { const t = -z / dz; if (t > 1e-6 && t < tb) { tb = t; hit = floorS; nx = 0; ny = 0; nz = 1; } }
      else if (dz > 0) { const t = (H - z) / dz; if (t > 1e-6 && t < tb) { tb = t; hit = ceilS; nx = 0; ny = 0; nz = -1; } }
      if (!hit || !Number.isFinite(tb)) break;
      // the listener's sphere: energy into the bin it arrives in, weighted by the chord through the sphere
      if (order > 0) {
        const px = Rc[0] - x, py = Rc[1] - y, pz = zR - z, tc = px * dx + py * dy + pz * dz;
        if (tc > -rs && tc < tb + rs) {
          const q2 = px * px + py * py + pz * pz - tc * tc;
          if (q2 < rs * rs) {
            const ch = 2 * Math.sqrt(rs * rs - q2), dist = path + Math.max(0, Math.min(tb, tc)), bin = Math.floor(dist / C / BIN);
            if (bin < nb) for (let b = 0; b < nB; b++) { const e = E[b] * Math.exp(-airL[b] * dist) * ch * norm; tot[b][bin] += e; if (diffuse) dif[b][bin] += e; }
          }
        }
      }
      path += tb; x += dx * tb; y += dy * tb; z += dz * tb;
      let mx = 0;
      for (let b = 0; b < nB; b++) { E[b] *= 1 - hit.al[b]; if (E[b] > mx) mx = E[b]; }
      if (mx * Math.exp(-airL[0] * path) < 1e-6) break;
      order++;
      if (nx * dx + ny * dy + nz * dz > 0) { nx = -nx; ny = -ny; nz = -nz; }
      if (rnd() < hit.sm) {
        // scattered: a new direction round the normal, weighted by the cosine (Lambert)
        const u1 = rnd(), u2 = 2 * Math.PI * rnd(), ct = Math.sqrt(u1), st = Math.sqrt(1 - u1);
        const ax = Math.abs(nx) < 0.9 ? 1 : 0, ay = ax ? 0 : 1;
        let t1x = ny * 0 - nz * ay, t1y = nz * ax - nx * 0, t1z = nx * ay - ny * ax; const tl = Math.hypot(t1x, t1y, t1z) || 1; t1x /= tl; t1y /= tl; t1z /= tl;
        const t2x = ny * t1z - nz * t1y, t2y = nz * t1x - nx * t1z, t2z = nx * t1y - ny * t1x, cu = Math.cos(u2) * st, su = Math.sin(u2) * st;
        dx = nx * ct + t1x * cu + t2x * su; dy = ny * ct + t1y * cu + t2y * su; dz = nz * ct + t1z * cu + t2z * su;
        diffuse = true;
      } else { const dot = dx * nx + dy * ny + dz * nz; dx -= 2 * dot * nx; dy -= 2 * dot * ny; dz -= 2 * dot * nz; }
      x += nx * 1e-6; y += ny * 1e-6; z += nz * 1e-6;
    }
  }
  return { tot, dif, BIN, nb };
}
// the ray histograms as energy per sample over time, smoothed (±14 ms); where the rays run thin, the decay carries
// on at the room's reverberation time
function rayEnvelope(rays, T, sr) {
  const { BIN, nb } = rays, W = 7;
  const mk = (h, b) => {
    const s = new Float64Array(nb); let acc = 0;
    for (let i = 0; i < nb + W; i++) { if (i < nb) acc += h[i]; if (i - 2 * W - 1 >= 0) acc -= h[i - 2 * W - 1]; const c = i - W; if (c >= 0 && c < nb) s[c] = acc / (2 * W + 1); }
    let pk = 0; for (const v of s) pk = Math.max(pk, v);
    let last = nb - 1; while (last > 0 && s[last] < pk * 1e-5) last--;
    const dec = 6.91 / T[b];
    for (let i = last + 1; i < nb; i++) s[i] = s[last] * Math.exp(-2 * dec * (i - last) * BIN);
    for (let i = 0; i < nb; i++) s[i] /= BIN * sr;
    return { s, last, dec };
  };
  const tot = rays.tot.map(mk), dif = rays.dif.map(mk);
  const at = (set, b, t) => { const e = set[b], i = t / BIN; if (i < nb - 1) { const i0 = Math.max(0, Math.floor(i)), f = i - i0; return e.s[i0] * (1 - f) + e.s[i0 + 1] * f; } return e.s[nb - 1] * Math.exp(-2 * e.dec * (t - (nb - 1) * BIN)); };
  return { tot: (b, t) => at(tot, b, t), dif: (b, t) => at(dif, b, t) };
}

// ---------- the low end as waves: a 3D finite-difference simulation of the room below about 250 Hz ----------
// Small and medium rooms, where the modes (the boomy resonances) and sound bending round things matter, get the
// actual wave behaviour in the lows; it is crossed over (Linkwitz-Riley, 200 Hz) into the ray model above. Walls are
// rigid in the scheme and the decay is applied at the room's low-band reverberation time. Runs in steps and gives
// way as soon as a newer request arrives.
const FMAX = 280;
function waveSize(room, T) {
  const xs = room.pts.map((p) => p[0]), ys = room.pts.map((p) => p[1]), dx = C / (FMAX * 6.5), dt = (dx / (C * Math.sqrt(3))) * 0.98;
  const nx = Math.ceil((Math.max(...xs) - Math.min(...xs)) / dx) + 3, ny = Math.ceil((Math.max(...ys) - Math.min(...ys)) / dx) + 3, nz = Math.ceil(room.h / dx) + 2;
  const tSim = Math.min(3, Math.max(0.5, ((T[0] + T[1] + T[2]) / 3) * 1.1)), steps = Math.ceil(tSim / dt);
  return { dx, dt, nx, ny, nz, steps, work: nx * ny * nz * steps };
}
async function waveLow(room, objs, speakers, zS, micsList, zR, sr, T, alive) {
  const H = room.h, z0 = waveSize(room, T), { dx, dt, nx, ny, nz, steps } = z0;
  const x0 = Math.min(...room.pts.map((p) => p[0])) - dx, y0 = Math.min(...room.pts.map((p) => p[1])) - dx;
  const idx = new Int32Array(nx * ny * nz).fill(-1), cells = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * dx, y = y0 + j * dx, z = (k + 0.5) * dx;
    if (z > H || !inside(room.pts, x, y)) continue;
    if (objs.some((o) => z < Math.min(o.h, H) && inside(o.pts, x, y))) continue;
    idx[i + nx * (j + ny * k)] = cells.length; cells.push(i + nx * (j + ny * k));
  }
  const n = cells.length; if (n < 8) return null;
  const nbr = new Int32Array(n * 6), cnt = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const g = cells[c], i = g % nx, j = Math.floor(g / nx) % ny, k = Math.floor(g / (nx * ny));
    const nn = [i > 0 ? g - 1 : -1, i < nx - 1 ? g + 1 : -1, j > 0 ? g - nx : -1, j < ny - 1 ? g + nx : -1, k > 0 ? g - nx * ny : -1, k < nz - 1 ? g + nx * ny : -1];
    let m = 0; for (let q = 0; q < 6; q++) { const v = nn[q] >= 0 ? idx[nn[q]] : -1; nbr[c * 6 + q] = v; if (v >= 0) m++; } cnt[c] = m;
  }
  const cellAt = (x, y, z) => { const i = Math.round((x - x0) / dx), j = Math.round((y - y0) / dx), k = Math.max(0, Math.round(z / dx - 0.5)); let best = -1, bd = Infinity; for (let dk = -1; dk <= 1; dk++) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj, kk = k + dk; if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) continue; const c = idx[ii + nx * (jj + ny * kk)]; if (c < 0) continue; const d = (x0 + ii * dx - x) ** 2 + (y0 + jj * dx - y) ** 2 + ((kk + 0.5) * dx - z) ** 2; if (d < bd) { bd = d; best = c; } } return best; };
  const lam2 = ((C * dt) / dx) ** 2, Tl = (T[0] + T[1] + T[2]) / 3, dl = (6.91 / Tl) * dt, a1 = 1 / (1 + dl), b1 = 1 - dl;
  // the source: a Gaussian derivative (no DC, flat enough to FMAX), taken out again afterwards
  const sg = 0.83 / (Math.PI * FMAX), t0 = 5 * sg, pulse = new Float64Array(steps);
  for (let s = 0; s < steps; s++) { const t = s * dt - t0; pulse[s] = (-t / (sg * sg)) * Math.exp(-(t * t) / (2 * sg * sg)) * sg; }
  const out = [];
  for (const S of speakers) {
    const sc = cellAt(S[0], S[1], zS), rc = micsList.map((M) => cellAt(M.pos[0], M.pos[1], zR));
    if (sc < 0 || rc.some((c) => c < 0)) return null;
    let p0 = new Float32Array(n), p1 = new Float32Array(n), p2 = new Float32Array(n);
    const rec = rc.map(() => new Float64Array(steps));
    for (let s = 0; s < steps; s++) {
      for (let c = 0; c < n; c++) {
        const o = c * 6; let lap = -cnt[c] * p1[c];
        for (let q = 0; q < 6; q++) { const v = nbr[o + q]; if (v >= 0) lap += p1[v]; }
        p2[c] = (2 * p1[c] - b1 * p0[c] + lam2 * lap) * a1;
      }
      p2[sc] += pulse[s];
      for (let m = 0; m < rc.length; m++) rec[m][s] = p2[rc[m]];
      const t = p0; p0 = p1; p1 = p2; p2 = t;
      if (s % 300 === 299) { await new Promise((r) => setTimeout(r, 0)); if (!alive()) return null; }
    }
    // the response: receiver over source (regularised), kept below the crossover band, resampled to the context's rate
    const fsF = 1 / dt, Nf = pow2(steps * 2), sRe = new Float64Array(Nf), sIm = new Float64Array(Nf);
    sRe.set(pulse); fft(sRe, sIm, false);
    let smax = 0; for (let k = 0; k <= Nf / 2; k++) smax = Math.max(smax, sRe[k] * sRe[k] + sIm[k] * sIm[k]);
    const Lo = pow2(Math.ceil(steps * dt * sr)), irs = [];
    for (const r of rec) {
      const rRe = new Float64Array(Nf), rIm = new Float64Array(Nf); rRe.set(r); fft(rRe, rIm, false);
      const hRe = new Float64Array(Nf / 2 + 1), hIm = new Float64Array(Nf / 2 + 1);
      for (let k = 0; k <= Nf / 2; k++) { const d = sRe[k] * sRe[k] + sIm[k] * sIm[k] + smax * 1e-3; hRe[k] = (rRe[k] * sRe[k] + rIm[k] * sIm[k]) / d; hIm[k] = (rIm[k] * sRe[k] - rRe[k] * sIm[k]) / d; }
      const oRe = new Float64Array(Lo), oIm = new Float64Array(Lo);
      for (let j = 1; j <= Lo / 2; j++) {
        const f = (j * sr) / Lo; if (f > 360) break;
        const taper = f < 20 ? f / 20 : f > 300 ? Math.max(0, (360 - f) / 60) : 1, kf = f / (fsF / Nf), k0 = Math.floor(kf), u = kf - k0;
        if (k0 + 1 > Nf / 2) break;
        oRe[j] = (hRe[k0] * (1 - u) + hRe[k0 + 1] * u) * taper; oIm[j] = (hIm[k0] * (1 - u) + hIm[k0 + 1] * u) * taper;
      }
      for (let j = 1; j < Lo / 2; j++) { oRe[Lo - j] = oRe[j]; oIm[Lo - j] = -oIm[j]; }
      fft(oRe, oIm, true);
      irs.push(Float32Array.from(oRe));
    }
    out.push(irs);
  }
  return out;
}
// Linkwitz-Riley crossover halves (two Butterworth biquads each), in place
function lr4(x, fc, sr, high) {
  const w = (2 * Math.PI * fc) / sr, cw = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2);
  const b0 = high ? (1 + cw) / 2 : (1 - cw) / 2, b1 = high ? -(1 + cw) : 1 - cw, a0 = 1 + al, a1 = -2 * cw, a2 = 1 - al;
  for (let pass = 0; pass < 2; pass++) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
  }
  return x;
}

// ---------- the room ----------
function reverbTimes(r) {
  const A = area(r.pts), H = r.h, objs = r.objects || [];
  let V = A * H, objS = 0;
  const wallS = r.pts.map((p, i) => { const q = r.pts[(i + 1) % r.pts.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) * H; });
  for (const o of objs) { const oh = Math.min(o.h, H); V -= area(o.pts) * oh; objS += perim(o.pts) * oh + area(o.pts); }
  const S = wallS.reduce((a, b) => a + b, 0) + 2 * A + objS;
  V = Math.max(V, A * H * 0.2);
  return BANDS.map((_, b) => {
    let Aeq = A * mat(r.floor)[b] + A * mat(r.ceiling)[b] + (r.furn / 100) * A * FURNISH[b];
    wallS.forEach((s, i) => { Aeq += s * mat(wallMat(r, i))[b]; });
    for (const o of objs) Aeq += (perim(o.pts) * Math.min(o.h, H) + area(o.pts)) * mat(o.mat)[b];
    const abar = Math.min(0.95, Aeq / S), m = AIR_DB_KM[b] / 1000 / 4.343;
    return Math.min(14, (0.161 * V) / (-S * Math.log(1 - abar) + 4 * m * V));
  });
}

function compute(msg) {
  const { room, lis, mic, sr, id } = msg, T = reverbTimes(room);
  const speakers = msg.spk === "stereo" && msg.srcL && msg.srcR ? [msg.srcL, msg.srcR] : [msg.src];
  const aim = [(speakers[0][0] + speakers[speakers.length - 1][0]) / 2, (speakers[0][1] + speakers[speakers.length - 1][1]) / 2];
  let mics, spacing, cohK;
  if (mic === "binaural") {
    // ears 17.5 cm apart, each looking out to its side; the arrival times give the delay between them
    const facing = Math.atan2(aim[1] - lis[1], aim[0] - lis[0]), left = [Math.sin(facing), -Math.cos(facing)], la = Math.atan2(left[1], left[0]);
    spacing = 0.175; cohK = 1;
    mics = [
      { pos: [lis[0] + left[0] * 0.0875, lis[1] + left[1] * 0.0875], axis: la, face: facing, card: false, ear: true },
      { pos: [lis[0] - left[0] * 0.0875, lis[1] - left[1] * 0.0875], axis: la + Math.PI, face: facing, card: false, ear: true },
    ];
  } else if (mic === "split" && msg.micL && msg.micR) {
    // two microphones placed anywhere, each an omni
    mics = [msg.micL, msg.micR].map((pos) => ({ pos, axis: Math.atan2(aim[1] - pos[1], aim[0] - pos[0]), card: false }));
    spacing = Math.max(0.05, Math.hypot(msg.micL[0] - msg.micR[0], msg.micL[1] - msg.micR[1])); cohK = 1;
  } else {
    // a pair at the listener: ORTF (cardioids 17 cm apart, 110 degrees) or a wide spaced pair of omnis
    const facing = Math.atan2(aim[1] - lis[1], aim[0] - lis[0]), left = [Math.sin(facing), -Math.cos(facing)];
    spacing = mic === "ab" ? 0.6 : 0.17; cohK = mic === "ab" ? 1 : 0.65;
    const ang = mic === "ab" ? 0 : (55 * Math.PI) / 180;
    mics = [
      { pos: [lis[0] + (left[0] * spacing) / 2, lis[1] + (left[1] * spacing) / 2], axis: facing - ang, card: mic !== "ab" },
      { pos: [lis[0] - (left[0] * spacing) / 2, lis[1] - (left[1] * spacing) / 2], axis: facing + ang, card: mic !== "ab" },
    ];
  }
  const parts = speakers.map((S, si) => pairIR(room, S, mics, T, sr, id * 7 + si * 977, spacing, cohK, msg.draft, msg.tMixFix, si));
  const micInfo = mics.map((m) => ({ pos: m.pos, axis: m.axis, card: m.card }));
  // a draft: the early part only, at the scale of the last full result
  if (msg.draft) { const early = parts.flatMap((p) => p.early); for (const o of early) for (let i = 0; i < o.length; i++) o[i] *= msg.scale; return { id, sr, draft: true, early, tMix: parts[0].tMix, mics: micInfo }; }
  const data = parts.flatMap((p) => p.out), early = parts.flatMap((p) => p.early), late = parts.flatMap((p) => p.late);
  // one level for all of them (a stereo pair keeps its balance), then the convolver's own normalisation worked out
  // here instead (so the early and late parts, in two convolvers, add up exactly as the one response would):
  // the browser scales by -58 dB over the RMS of the whole response, by 44.1 kHz over the rate, and by half for true stereo
  const scale = normScale(data, sr);
  for (const set of [data, early, late]) for (const o of set) for (let i = 0; i < o.length; i++) o[i] *= scale;
  const ws = waveSize(room, T);
  return { id, sr, data, early, late, scale, T, tMix: parts[0].tMix, mics: micInfo, nRefl: parts[0].nRefl, wave: ws.work * speakers.length < 3e8, lowState: { speakers, mics, T } };
}
// the level the response is played at: like the browser's own normalisation (over its average level per sample, so a
// longer room is a louder reverb, and half for true stereo) but measured from 250 Hz to 4 kHz, the band that sounds
// loud, so a brighter or duller top end doesn't move the whole reverb up or down. K keeps the old Living room level.
const NORM_K = 8.477876e-4;
const midEnergy = (data, sr) => { let e = 0; for (const o of data) { const y = lr4(lr4(Float32Array.from(o), 177, sr, true), 5657, sr, false); for (let i = 0; i < y.length; i++) e += y[i] * y[i]; } return e; };
function normScale(data, sr) {
  const rms = Math.max(1e-9, Math.sqrt(midEnergy(data, sr) / (data.length * data[0].length)));
  return (NORM_K / rms) * (44100 / sr) * (data.length === 4 ? 0.5 : 1);
}

// noise for the diffuse sound (STFT synthesis, sine window at half overlap), two channels with the coherence a diffuse
// field has between two mics this far apart; env(c, b, t) gives the energy per sample, per band, at time t
const rayCache = {};
function diffuseNoise(env, start, len, sr, spacing, cohK, seedIn) {
  const F = 1024, hop = 512, masksT = bandMasks(F, sr), win2 = new Float32Array(F);
  for (let i = 0; i < F; i++) win2[i] = Math.sin((Math.PI * (i + 0.5)) / F);
  const olaGain = (() => { let s = 0; for (let i = 0; i < F; i++) s += win2[i] * win2[i]; return s / hop; })();
  const out = [new Float32Array(len + F), new Float32Array(len + F)];
  let seed = seedIn >>> 0 || 1;
  const gauss = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (((seed >>> 0) / 4294967296) * 2 - 1) * 1.7320508; };
  const coh = new Float32Array(F / 2 + 1);
  for (let k = 0; k <= F / 2; k++) { const kd = (2 * Math.PI * ((k * sr) / F) * spacing) / C; coh[k] = (kd < 1e-6 ? 1 : Math.sin(kd) / kd) * cohK; }
  const reA = new Float64Array(F), imA = new Float64Array(F), reB = new Float64Array(F), imB = new Float64Array(F);
  for (let f0 = Math.max(0, start - F); f0 < len; f0 += hop) {
    const tc = (f0 + F / 2) / sr;
    const mag = [0, 1].map((c) => BANDS.map((_, b) => Math.sqrt(Math.max(0, env(c, b, tc)) / olaGain)));
    for (let k = 0; k <= F / 2; k++) {
      let ma = 0, mb = 0; for (let b = 0; b < BANDS.length; b++) { ma += masksT[b][k] * mag[0][b]; mb += masksT[b][k] * mag[1][b]; }
      const g1r = gauss(), g1i = gauss(), g2r = gauss(), g2i = gauss(), y = coh[k], s = Math.sqrt(Math.max(0, 1 - y * y));
      reA[k] = ma * g1r * Math.SQRT1_2; imA[k] = ma * g1i * Math.SQRT1_2;
      reB[k] = mb * (y * g1r + s * g2r) * Math.SQRT1_2; imB[k] = mb * (y * g1i + s * g2i) * Math.SQRT1_2;
      if (k === 0 || k === F / 2) { imA[k] = 0; imB[k] = 0; }
    }
    for (let k = 1; k < F / 2; k++) { reA[F - k] = reA[k]; imA[F - k] = -imA[k]; reB[F - k] = reB[k]; imB[F - k] = -imB[k]; }
    fft(reA, imA, true); fft(reB, imB, true);
    for (let i = 0; i < F; i++) { out[0][f0 + i] += reA[i] * F * win2[i] / Math.sqrt(F); out[1][f0 + i] += reB[i] * F * win2[i] / Math.sqrt(F); }
  }
  return out;
}

// one speaker to the two microphones
function pairIR(room, src, mics, T, sr, id, spacing, cohK, draft, tMixFix, si) {
  const H = room.h, zS = 1.5, zR = 1.6, objs = (room.objects || []).filter((o) => o.pts && o.pts.length >= 3);
  // a draft (while something is being dragged) traces fewer orders: quick enough to follow the pointer
  const nWalls = room.pts.length, N2 = draft ? (nWalls <= 6 ? 3 : 2) : nWalls <= 4 ? 5 : nWalls <= 6 ? 4 : 3, Nz = draft ? 2 : 3, Ntot = N2 + 2;
  const { all, walls } = imageTree(room.pts, src, N2, 40000);
  const zImgs = [];
  for (let m = -Nz; m <= Nz; m++) {
    zImgs.push({ z: 2 * m * H + zS, fl: Math.abs(m), ce: Math.abs(m) });
    zImgs.push({ z: 2 * m * H - zS, fl: m >= 1 ? m - 1 : 1 - m, ce: m >= 1 ? m : -m });
  }
  const rwall = room.pts.map((_, i) => BANDS.map((__, b) => Math.sqrt(1 - mat(wallMat(room, i))[b])));
  const rf = BANDS.map((_, b) => Math.sqrt(1 - mat(room.floor)[b])), rc = BANDS.map((_, b) => Math.sqrt(1 - mat(room.ceiling)[b]));
  // the mirror share of each bounce (the rest is scattered, and ray traced)
  const sw = room.pts.map((_, i) => scat(wallMat(room, i)).map((s) => Math.sqrt(1 - s))), sf = scat(room.floor, (room.furn / 100) * 0.4).map((s) => Math.sqrt(1 - s)), scl = scat(room.ceiling).map((s) => Math.sqrt(1 - s));
  const air = AIR_DB_KM.map((d) => d / 1000 / 20); // dB per metre, pressure
  // measured ears for the direct sound and the first two bounces, when the mics are the head
  const head = mics[0].ear ? [(mics[0].pos[0] + mics[1].pos[0]) / 2, (mics[0].pos[1] + mics[1].pos[1]) / 2] : null;
  const ears = head && HRTF && HRTF.length ? hrirs(sr) : null, face = head ? mics[0].face : 0;
  const hrtfRefl = [];
  // the measured ears are 128 samples long: too short to carry the bass, and the head hardly touches it anyway; so
  // below 400 Hz (the three lowest bands) each of these arrives at each ear plainly, from its own distance
  const LOWB = 3;
  const earsLow = (gains, d0, ix, iy, iz) => mics.forEach((M, c) => { const d = Math.hypot(ix - M.pos[0], iy - M.pos[1], iz - zR), g = new Float32Array(BANDS.length); for (let b = 0; b < LOWB; b++) g[b] = (gains[b] * d0) / Math.max(d, 0.2); refl[c].push({ t: d / C, gains: g }); });
  const dirOf = (px, py, pz) => { const fx = Math.cos(face), fy = Math.sin(face), rx = -Math.sin(face), ry = Math.cos(face); return { az: (Math.atan2(px * rx + py * ry, px * fx + py * fy) * 180) / Math.PI, el: (Math.atan2(pz, Math.hypot(px, py)) * 180) / Math.PI }; };
  // the straight line blocked (a wall, an inside corner, a tall object): the direct sound comes round the edges instead
  const directBlocked = mics.map((M) => blockedLine(room, objs, src, zS, M.pos, zR));

  // reflections for each mic
  const refl = mics.map(() => []);
  let tComplete = Infinity, tMaxRefl = 0;
  mics.forEach((M, c) => {
    for (const node of all) {
      const p = trace(node, walls, M.pos);
      if (!p || !clearOf([...p, src], walls)) continue; // a path through a wall (an L-shaped room) isn't one
      const wr = node.wr || (node.wr = BANDS.map((_, b) => node.seq.reduce((m, wi) => m * rwall[wi][b] * sw[wi][b], 1)));
      const ob = objs.length ? blocked([...p, src], objs, H, null) : null;
      const nw = node.seq.length, dx = node.img[0] - M.pos[0], dy = node.img[1] - M.pos[1], d2 = Math.hypot(dx, dy);
      let earB = null;
      for (const zi of zImgs) {
        const order = nw + zi.fl + zi.ce;
        if (order > Ntot) continue;
        const dz = zi.z - zR, d = Math.hypot(d2, dz), t = d / C;
        // the first time a reflection of the highest order arrives: beyond it the set is incomplete
        if (order === Ntot && c === 0) tComplete = Math.min(tComplete, t);
        tMaxRefl = Math.max(tMaxRefl, t);
        if (order === 0 && directBlocked[c]) continue;
        if (ears && order <= 2) continue; // done with the measured ears below
        let g = 1 / Math.max(d, 0.2);
        if (M.card) { const cosA = (dx * Math.cos(M.axis) + dy * Math.sin(M.axis)) / d; g *= 0.5 + 0.5 * cosA; }
        const gains = new Float32Array(BANDS.length), eb = M.ear ? earB || (earB = earBands(M, dx, dy)) : null;
        for (let b = 0; b < BANDS.length; b++) gains[b] = g * wr[b] * (rf[b] * sf[b]) ** zi.fl * (rc[b] * scl[b]) ** zi.ce * Math.pow(10, -air[b] * d) * (order > 0 && ob ? ob[b] : 1) * (eb ? eb[b] : 1);
        refl[c].push({ t, gains });
      }
    }
    // first reflections off the objects' faces (straight across, and once off the floor)
    for (const o of objs) {
      const oh = Math.min(o.h, H), hk = Math.min(1, oh / 1.6), so = scat(o.mat, 0.25).map((s) => Math.sqrt(1 - s)), ro = BANDS.map((_, b) => Math.sqrt(1 - mat(o.mat)[b]) * so[b]);
      for (let e = 0; e < o.pts.length; e++) {
        const a = o.pts[e], b2 = o.pts[(e + 1) % o.pts.length];
        const sS = orient(a, b2, src), sR = orient(a, b2, M.pos);
        if (sS * sR <= 0) continue;
        const L = Math.hypot(b2[0] - a[0], b2[1] - a[1]) || 1, nx = -(b2[1] - a[1]) / L, ny = (b2[0] - a[0]) / L, sg = Math.sign(sS) * Math.sign(orient(a, b2, [a[0] + nx, a[1] + ny]));
        if (inside(o.pts, (a[0] + b2[0]) / 2 + nx * 0.02 * sg, (a[1] + b2[1]) / 2 + ny * 0.02 * sg)) continue; // the speaker is on the inside of this face
        const img = mirror(src, a, b2), P = cross(M.pos, img, a, b2);
        if (!P) continue;
        if (walls.some(([wa, wb]) => segX(M.pos, P, wa, wb) || segX(P, src, wa, wb))) continue;
        const ob = blocked([M.pos, P, src], objs, H, o);
        const dx = img[0] - M.pos[0], dy = img[1] - M.pos[1], d2 = Math.hypot(dx, dy);
        for (const [z, fl] of [[zS, 0], [-zS, 1]]) {
          const d = Math.hypot(d2, z - zR), t = d / C;
          let g = (1 / Math.max(d, 0.2)) * hk;
          if (M.card) { const cosA = (dx * Math.cos(M.axis) + dy * Math.sin(M.axis)) / d; g *= 0.5 + 0.5 * cosA; }
          const gains = new Float32Array(BANDS.length);
          for (let b = 0; b < BANDS.length; b++) gains[b] = g * ro[b] * (rf[b] * sf[b]) ** fl * Math.pow(10, -air[b] * d) * (ob ? ob[b] : 1);
          if (ears) { if (c === 0) { const hx = img[0] - head[0], hy = img[1] - head[1], hd = Math.hypot(hx, hy, z - zR), hg = gains.map((v) => (v * d) / Math.max(hd, 0.2)); hrtfRefl.push({ t: hd / C, gains: hg, ...dirOf(hx, hy, z - zR) }); earsLow(hg, hd, img[0], img[1], z); } continue; }
          const eb = M.ear ? earBands(M, dx, dy) : null; if (eb) for (let b = 0; b < BANDS.length; b++) gains[b] *= eb[b];
          refl[c].push({ t, gains });
        }
      }
    }
    // the direct sound round the edges, when the straight line is blocked
    if (directBlocked[c] && !ears) for (const dp of diffractPaths(room, objs, src, zS, M.pos, zR)) {
      const dx = dp.pt[0] - M.pos[0], dy = dp.pt[1] - M.pos[1], hd = Math.hypot(dx, dy, dp.z - zR) || 1;
      let g = 1 / Math.max(dp.len, 0.2);
      if (M.card) { const cosA = (dx * Math.cos(M.axis) + dy * Math.sin(M.axis)) / hd; g *= 0.5 + 0.5 * cosA; }
      const eb = M.ear ? earBands(M, dx, dy) : null, gains = new Float32Array(BANDS.length);
      for (let b = 0; b < BANDS.length; b++) gains[b] = g * dp.gains[b] * Math.pow(10, -air[b] * dp.len) * (eb ? eb[b] : 1);
      refl[c].push({ t: dp.len / C, gains });
    }
  });
  // the measured ears: direct and first two bounces from the centre of the head (the ears' own filters hold the
  // delay between them); the direct sound round the edges too
  if (ears) {
    for (const node of all) {
      if (node.seq.length > 2) continue;
      const p = trace(node, walls, head);
      if (!p || !clearOf([...p, src], walls)) continue;
      const ob = objs.length ? blocked([...p, src], objs, H, null) : null, nw = node.seq.length;
      const hx = node.img[0] - head[0], hy = node.img[1] - head[1], d2 = Math.hypot(hx, hy);
      for (const zi of zImgs) {
        const order = nw + zi.fl + zi.ce; if (order > 2) continue;
        if (order === 0 && blockedLine(room, objs, src, zS, head, zR)) continue;
        const dz = zi.z - zR, d = Math.hypot(d2, dz), g = 1 / Math.max(d, 0.2), gains = new Float32Array(BANDS.length);
        for (let b = 0; b < BANDS.length; b++) gains[b] = g * node.seq.reduce((m, wi) => m * rwall[wi][b] * sw[wi][b], 1) * (rf[b] * sf[b]) ** zi.fl * (rc[b] * scl[b]) ** zi.ce * Math.pow(10, -air[b] * d) * (order > 0 && ob ? ob[b] : 1);
        hrtfRefl.push({ t: d / C, gains, ...dirOf(hx, hy, dz) }); earsLow(gains, d, node.img[0], node.img[1], zi.z);
      }
    }
    if (blockedLine(room, objs, src, zS, head, zR)) for (const dp of diffractPaths(room, objs, src, zS, head, zR)) {
      const gains = new Float32Array(BANDS.length); for (let b = 0; b < BANDS.length; b++) gains[b] = (dp.gains[b] / Math.max(dp.len, 0.2)) * Math.pow(10, -air[b] * dp.len);
      hrtfRefl.push({ t: dp.len / C, gains, ...dirOf(dp.pt[0] - head[0], dp.pt[1] - head[1], dp.z - zR) });
      mics.forEach((M, c) => { const g = new Float32Array(BANDS.length); for (let b = 0; b < LOWB; b++) g[b] = gains[b]; refl[c].push({ t: dp.len / C, gains: g }); });
    }
  }
  const tMix = tMixFix || Math.max(0.012, Math.min(0.35, (Number.isFinite(tComplete) ? tComplete : tMaxRefl) * 0.9));
  const len = Math.min(Math.round(sr * Math.min(10, tMix + Math.max(...T) * 1.05 + 0.05)), sr * 10);

  // ----- early part (the mirror reflections): per-band impulse trains, filtered and summed in the frequency domain -----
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
  // the measured ears' reflections: each its band filter (a short linear-phase filter from the band gains) through
  // the ears' responses for its direction
  if (ears && hrtfRefl.length) {
    const NF = 256, mk = bandMasks(NF, sr), re = new Float64Array(NF), im = new Float64Array(NF);
    for (const r of hrtfRefl) {
      re.fill(0); im.fill(0);
      for (let k = 0; k <= NF / 2; k++) { let g = 0; for (let b = LOWB; b < BANDS.length; b++) g += r.gains[b] * mk[b][k]; re[k] = g; }
      for (let k = 1; k < NF / 2; k++) re[NF - k] = re[k];
      fft(re, im, true);
      const fir = new Float64Array(NF); for (let i = 0; i < NF; i++) fir[i] = re[(i + NF / 2) % NF] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / NF));
      const [hl, hr] = hrirFor(ears, r.az, r.el), at = Math.round(r.t * sr) - NF / 2;
      for (const [e, h] of [[early[0], hl], [early[1], hr]]) for (let i = 0; i < NF; i++) { const v = fir[i]; if (!v) continue; const base = at + i; for (let j = 0; j < h.length; j++) { const q = base + j; if (q >= 0 && q < e.length) e[q] += v * h[j]; } }
    }
  }
  const tFirst = Math.min(...mics.map((M) => Math.hypot(src[0] - M.pos[0], src[1] - M.pos[1], zS - zR) / C));
  // a draft: the early part alone (with the last full result's scattered sound, if there is one)
  if (draft) {
    const nE = iMix + xfade, w = (i) => Math.min(1, Math.max(0, (i - (iMix - xfade)) / (2 * xfade)));
    const cached = rayCache[si], dn = cached ? diffuseNoise((c, b, t) => cached.dif(b, t), Math.round(tFirst * sr), nE, sr, spacing, cohK, id) : null;
    if (dn) { const iF = Math.round(tFirst * sr); for (const nz of dn) for (let i = 0; i < Math.min(nz.length, iF); i++) nz[i] = 0; }
    const earlyOnly = early.map((e, c) => { const o = new Float32Array(nE); for (let i = 0; i < nE && i < e.length; i++) { const u = w(i); o[i] = e[i] * Math.cos((Math.PI / 2) * u) + (dn ? dn[c][i] * (1 - u) : 0); } return o; });
    return { early: earlyOnly, tMix };
  }

  // ----- the scattered sound and the decay: ray traced; noise shaped by what the rays bring back, in time and per
  // band: before the mixing time only what has been scattered (the mirror part is the image sources), after it all
  const rays = traceRays(room, objs, src, zS, head || [(mics[0].pos[0] + mics[1].pos[0]) / 2, (mics[0].pos[1] + mics[1].pos[1]) / 2], zR, len / sr + 0.05, (id * 2654435761) ^ 0x51ed);
  const env = rayEnvelope(rays, T, sr);
  rayCache[si] = env;
  const tx = xfade / sr;
  const noise = diffuseNoise((c, b, t) => { const u = Math.min(1, Math.max(0, (t - (tMix - tx)) / (2 * tx))); return (1 - u) * env.dif(b, t) + u * env.tot(b, t); }, Math.round(tFirst * sr), len, sr, spacing, cohK, (0x9e3779b9 ^ (id * 2654435761)) >>> 0);

  // ----- join: the mirror reflections fade out at the mixing time; the diffuse sound runs throughout. Kept apart
  // too: the early part (it changes as things move) and the late part (it doesn't), for two convolvers -----
  const iFirst = Math.round(tFirst * sr), ramp = Math.round(0.001 * sr);
  for (const nz of noise) for (let i = 0; i < Math.min(nz.length, iFirst + ramp); i++) nz[i] *= i < iFirst ? 0 : (i - iFirst) / ramp;
  const out = [new Float32Array(len), new Float32Array(len)], nE = iMix + xfade;
  const eOut = [new Float32Array(nE), new Float32Array(nE)], lOut = [new Float32Array(len), new Float32Array(len)];
  for (let c = 0; c < 2; c++) {
    const e = early[c], nz = noise[c], o = out[c];
    for (let i = 0; i < len; i++) {
      const u = Math.min(1, Math.max(0, (i - (iMix - xfade)) / (2 * xfade)));
      const ev = i < e.length ? e[i] * Math.cos((Math.PI / 2) * u) : 0, lv = nz[i] * u;
      o[i] = ev + nz[i]; lOut[c][i] = lv; if (i < nE) eOut[c][i] = ev + nz[i] * (1 - u);
    }
  }
  return { out, early: eOut, late: lOut, tMix, nRefl: refl[0].length };
}

// the low end as waves, added once the rest has been sent (only small and medium rooms): the response is split at
// 200 Hz, the ray and image part above and the wave part below
async function refine(r, msg, alive) {
  const { room, sr } = msg, { speakers, mics, T } = r.lowState, objs = (room.objects || []).filter((o) => o.pts && o.pts.length >= 3);
  const waves = await waveLow(room, objs, speakers, 1.5, mics, 1.6, sr, T, alive);
  if (!waves || !alive()) return null;
  const FC = 200, iMix = Math.round(r.tMix * sr), xfade = Math.round(0.012 * sr), nE = r.early[0].length;
  // matched over the whole wave band (40-280 Hz): the waves give the modes their real peaks and dips, the energy
  // model gives the right level on average
  const bandE = (x) => { const y = lr4(lr4(Float32Array.from(x), 40, sr, true), 280, sr, false); let e = 0; for (let i = 0; i < y.length; i++) e += y[i] * y[i]; return e; };
  const oldMid = midEnergy(r.data, sr);
  for (let si = 0; si < speakers.length; si++) {
    const chs = [si * 2, si * 2 + 1];
    let eg = 0, ew = 0; for (const [m, ch] of chs.entries()) { eg += bandE(r.data[ch]); ew += bandE(waves[si][m]); }
    const k = ew > 0 ? Math.sqrt(eg / ew) : 0;
    for (const [m, ch] of chs.entries()) {
      const len = r.late[ch].length, wl = new Float32Array(len), wv = waves[si][m];
      for (let i = 0; i < Math.min(len, wv.length); i++) wl[i] = wv[i] * k;
      lr4(wl, FC, sr, false);
      // the early part filtered with room to ring out (what spills past it moves into the late part)
      const eh = new Float32Array(nE + 4096); eh.set(r.early[ch]); lr4(eh, FC, sr, true);
      const lh = lr4(Float32Array.from(r.late[ch]), FC, sr, true);
      for (let i = nE; i < eh.length && i < len; i++) lh[i] += eh[i];
      const eN = new Float32Array(nE), lN = new Float32Array(len), dN = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        const u = Math.min(1, Math.max(0, (i - (iMix - xfade)) / (2 * xfade)));
        lN[i] = lh[i] + wl[i] * u;
        if (i < nE) eN[i] = eh[i] + wl[i] * (1 - u);
        dN[i] = (i < nE ? eN[i] : 0) + lN[i];
      }
      r.early[ch] = eN; r.late[ch] = lN; r.data[ch] = dN;
    }
  }
  // the same level as before (measured as the level is set: 250 Hz to 4 kHz)
  const newMid = midEnergy(r.data, sr), f = newMid > 0 ? Math.sqrt(oldMid / newMid) : 1;
  for (const set of [r.data, r.early, r.late]) for (const o of set) for (let i = 0; i < o.length; i++) o[i] *= f;
  r.scale *= f; r.refined = true; delete r.lowState; delete r.wave;
  return r;
}

let curGen = 0;
const transfers = (r) => [...(r.data || []), ...(r.late || []), ...(r.early || [])].map((d) => d.buffer);
self.onmessage = async (e) => {
  const gen = ++curGen, msg = e.data;
  if (msg.mic === "binaural" && !HRTF) await loadHRTF();
  if (gen !== curGen) return; // a newer request came in while the ears were loading
  const r = compute(msg);
  const keep = !msg.draft && r.wave ? { ...r, data: r.data.map((d) => d.slice()), early: r.early.map((d) => d.slice()), late: r.late.map((d) => d.slice()) } : null;
  delete r.lowState; delete r.wave;
  self.postMessage(r, transfers(r));
  if (keep) { const ref = await refine(keep, msg, () => gen === curGen); if (ref && gen === curGen) self.postMessage(ref, transfers(ref)); }
};
