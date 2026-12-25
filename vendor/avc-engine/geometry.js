// geometry.js: geometries, the outlines objects are drawn with.
//
// A geometry is an SVG path inside a 1 × 1 box (0,0 is the top left); each vgraph stretches it to its own size.
// Geometries drawn in the studio also keep their points, as parts: lists of [x, y, round], where round 1 makes
// the point a curve's pull and 0 a corner. A part inside another part is a hole.

const GEOMETRIES = {
  bar: "M0 0H1V1H0Z",
  ellipse: "M0.5 0C0.776 0 1 0.224 1 0.5C1 0.776 0.776 1 0.5 1C0.224 1 0 0.776 0 0.5C0 0.224 0.224 0 0.5 0Z",
  triangle: "M.5 0L1 1H0Z",
  diamond: "M.5 0L1 .5L.5 1L0 .5Z",
  "half circle": "M0 1C0 0.448 0.224 0 0.5 0C0.776 0 1 0.448 1 1Z",
  plus: "M.35 0H.65V.35H1V.65H.65V1H.35V.65H0V.35H.35Z",
};

const n4 = v => { const r = Math.round(v * 10000) / 10000; return String(r === 0 ? 0 : r); };   // 4 decimals
const areaOf = pts => pts.reduce((a, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return a + x * y2 - x2 * y; }, 0) / 2;
function insidePts([x, y], pts) {                           // is the point inside the outline?
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// points → path. Holes are wound the other way round from what they're in, so a "nonzero" fill leaves them empty.
function pathFromParts(parts) {
  const closed = parts.filter(p => p.length >= 3);
  return closed.map(p => {
    const depth = closed.filter(q => q !== p && insidePts(p[0], q)).length;
    const want = depth % 2 ? -1 : 1, pts = Math.sign(areaOf(p)) === want ? p : [...p].reverse();
    const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], at = ([x, y]) => `${n4(x)} ${n4(y)}`;
    let d = pts[0][2] ? `M${at(mid(pts[n - 1], pts[0]))}Q${at(pts[0])} ${at(mid(pts[0], pts[1]))}` : `M${at(pts[0])}`;
    for (let i = 1; i < n; i++) {
      const p = pts[i];
      d += p[2] ? `L${at(mid(pts[i - 1], p))}Q${at(p)} ${at(mid(p, pts[(i + 1) % n]))}` : `L${at(p)}`;
    }
    return d + "Z";
  }).join("");
}

// path → the steps to trace it, for a renderer: [["M", [x, y]], ["L", [x, y]], ["C", [x1, y1], [x2, y2], [x, y]], ["Z"]].
// H and V become lines and Q becomes a cubic curve, so a renderer needs only those four.
const tracedPaths = new Map();
function traceOf(d) {
  if (tracedPaths.has(d)) return tracedPaths.get(d);
  const t = String(d).match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g) || [], steps = [];
  let cmd = "M", x = 0, y = 0, startX = 0, startY = 0, i = 0;
  const number = () => +t[i++];
  const pointAt = rel => { const px = number(), py = number(); return rel ? [x + px, y + py] : [px, py]; };
  while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) cmd = t[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === "Z") { steps.push(["Z"]); x = startX; y = startY; continue; }
    if (C === "M") { [x, y] = pointAt(rel); startX = x; startY = y; steps.push(["M", [x, y]]); cmd = rel ? "l" : "L"; }
    else if (C === "L") { [x, y] = pointAt(rel); steps.push(["L", [x, y]]); }
    else if (C === "H") { const v = number(); x = rel ? x + v : v; steps.push(["L", [x, y]]); }
    else if (C === "V") { const v = number(); y = rel ? y + v : v; steps.push(["L", [x, y]]); }
    else if (C === "C") { const a = pointAt(rel), b = pointAt(rel), end = pointAt(rel); steps.push(["C", a, b, end]); [x, y] = end; }
    else if (C === "Q") {              // a quadratic curve as a cubic: its control points two thirds of the way to the pull
      const pull = pointAt(rel), end = pointAt(rel), toward = (from, k) => from + (pull[k] - from) * 2 / 3;
      steps.push(["C", [toward(x, 0), toward(y, 1)], [toward(end[0], 0), toward(end[1], 1)], end]);
      [x, y] = end;
    } else break;                      // a command the engine doesn't trace (an arc): stop here
  }
  tracedPaths.set(d, steps);
  return steps;
}

// path → points, for paths of straight lines (M L H V Z). Returns null for a path with curves: the studio page
// follows those with round points (it can measure a curve; the engine can't).
function partsFromPath(d) {
  const t = String(d).match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g) || [];
  if (t.some(w => /^[a-z]$/i.test(w) && !/[mlhvz]/i.test(w))) return null;
  const parts = []; let cur = null, x = 0, y = 0, sx = 0, sy = 0, cmd = "M", i = 0;
  while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) cmd = t[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === "Z") { if (cur) parts.push(cur); cur = null; x = sx; y = sy; continue; }
    const a = +t[i++];
    if (C === "M") { if (cur) parts.push(cur); x = rel ? x + a : a; y = rel ? y + +t[i] : +t[i]; i++; sx = x; sy = y; cur = [[x, y, 0]]; cmd = rel ? "l" : "L"; }
    else if (C === "L") { x = rel ? x + a : a; y = rel ? y + +t[i] : +t[i]; i++; cur?.push([x, y, 0]); }
    else if (C === "H") { x = rel ? x + a : a; cur?.push([x, y, 0]); }
    else if (C === "V") { y = rel ? y + a : a; cur?.push([x, y, 0]); }
    else break;
  }
  if (cur) parts.push(cur);
  return parts.map(p => p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1] ? p.slice(0, -1) : p).filter(p => p.length >= 3);
}

// Shapes to start from, as points. ringPts: n points round the middle, at radius r (a number, or one per point).
const ringPts = (n, r, round = 0, turn = -Math.PI / 2, cx = 0.5, cy = 0.5) =>
  Array.from({ length: n }, (_, i) => { const a = turn + i * 2 * Math.PI / n, rr = typeof r === "function" ? r(i) : r; return [cx + rr * Math.cos(a), cy + rr * Math.sin(a), round]; });
const SHAPE_PRESETS = {
  rectangle: () => [[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]],
  ellipse: () => [ringPts(8, 0.54, 1, -Math.PI / 2)],
  triangle: () => [[[0.5, 0, 0], [1, 1, 0], [0, 1, 0]]],
  diamond: () => [[[0.5, 0, 0], [1, 0.5, 0], [0.5, 1, 0], [0, 0.5, 0]]],
  hexagon: () => [ringPts(6, 0.5)],
  octagon: () => [ringPts(8, 0.5, 0, -Math.PI / 2 + Math.PI / 8)],
  star: () => [ringPts(10, i => i % 2 ? 0.2 : 0.5)],
  cross: () => [[[.35, 0, 0], [.65, 0, 0], [.65, .35, 0], [1, .35, 0], [1, .65, 0], [.65, .65, 0], [.65, 1, 0], [.35, 1, 0], [.35, .65, 0], [0, .65, 0], [0, .35, 0], [.35, .35, 0]]],
  frame: () => [[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [[.25, .25, 0], [.75, .25, 0], [.75, .75, 0], [.25, .75, 0]]],
  ring: () => [ringPts(8, 0.54, 1), ringPts(8, 0.27, 1)],
  arch: () => [[[0, 1, 0], [0, .4, 0], [0, 0, 1], [1, 0, 1], [1, .4, 0], [1, 1, 0], [.7, 1, 0], [.7, .5, 0], [.7, .3, 1], [.3, .3, 1], [.3, .5, 0], [.3, 1, 0]]],
  lines: () => [0, 1, 2, 3].map(k => [[0, k / 4 + .04, 0], [1, k / 4 + .04, 0], [1, k / 4 + .2, 0], [0, k / 4 + .2, 0]]),
};
