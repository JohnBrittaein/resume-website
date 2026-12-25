// util.js: small helpers shared by every engine file.
//
// `events` is how the engine tells its host (the studio page, Max, or the tests) that something happened:
// the host calls events.on("hit", fn) and the engine calls events.emit("hit", …). Also number and color helpers.

const events = {
  listeners: {},
  on(name, fn) { (this.listeners[name] ||= []).push(fn); },
  emit(name, ...args) { for (const fn of this.listeners[name] || []) fn(...args); },
};

// ===== numbers =====
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = n => +(+n).toFixed(2);                         // 2 decimals, for messages
const nums = s => String(s).split(/[\s,]+/).map(Number).filter(n => n > 0);
// a repeatable random sequence from a seed (each vgraph's "random" value)
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ===== colors: "#rrggbb" text, or [r, g, b] 0..255 so they can blend =====
const rgbOf = hex => { const n = parseInt((hex || "#000000").slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const toHex = c => "#" + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const brightness = hex => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; };
function hsl(hex) {                                         // [hue 0..360, saturation 0..100, lightness 0..100]
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s * 100, l * 100];
}
function rgbOfHsl(h, s, l) {                                // hue 0..360, saturation and lightness 0..100 → [r, g, b]
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map(v => Math.round(v * 255));
}
