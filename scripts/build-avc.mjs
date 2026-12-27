// Builds src/modules/av-color/engine.js: the Audio Visual Color Project's engine (vendor/avc-engine/, copied from the
// project's engine/ folder) wrapped in one object, AVC, the way the project's build.py wraps it for Max, plus
// the plugin host (vendor/avc-host.js: the studio's built-in synth, playing into the patch bay).
//
//   node scripts/build-avc.mjs                      rebuild from vendor/avc-engine/
//   node scripts/build-avc.mjs ~/…/audio-visual-color-project   copy the engine in from the project first
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = path.join(ROOT, "vendor", "avc-engine");
const from = process.argv[2];
if (from) {
  const src = path.join(from, "engine");
  const order = fs.readFileSync(path.join(src, "load_order.txt"), "utf8");
  fs.mkdirSync(VENDOR, { recursive: true });
  fs.copyFileSync(path.join(src, "load_order.txt"), path.join(VENDOR, "load_order.txt"));
  for (const f of order.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))) fs.copyFileSync(path.join(src, f), path.join(VENDOR, f));
  console.log("copied the engine from", src);
}
const order = fs.readFileSync(path.join(VENDOR, "load_order.txt"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const engine = order.map((f) => fs.readFileSync(path.join(VENDOR, f), "utf8")).join("\n");
const host = fs.readFileSync(path.join(ROOT, "vendor", "avc-host.js"), "utf8");
const api = [
  "events", "loadExample", "loadProject", "projectData", "generate", "play", "stop", "advance", "drawList", "playLines", "axis", "hasLine",
  "jumpTo", "vgraphAt", "incomingNote", "command", "EXAMPLES", "MODES", "setupSynth", "synthNote",
  "TARGETS", "SOURCE_GROUPS", "CURVES", "COMBINE", "conn", "setKnob", "incomingCC", "SCALES", "scaleFrom", "scaleName", "NOTE_NAMES", "soundOf", "isDrawn", "knobs", "noteIn",
];
const out = `// Built by scripts/build-avc.mjs from vendor/avc-engine/ (the Audio Visual Color Project's engine) and
// vendor/avc-host.js. Edit those, not this file.
const AVC = (() => {
${engine}
${host}
return { ${api.join(", ")}, isPlaying: () => playing, settings: () => settings, piece: () => piece, curPhrase: () => curPhrase, conns: () => conns, envs: () => envs };
})();
`;
fs.writeFileSync(path.join(ROOT, "src", "modules", "av-color", "engine.js"), out);
console.log(`wrote src/modules/av-color/engine.js (${order.length} engine files + host, ${(out.length / 1024).toFixed(0)} KB)`);
