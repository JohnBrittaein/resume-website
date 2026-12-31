// Patchy Lab and its instruments. The pages in src/patchy-lab and the files in public/patchy-lab are made by the patchy-lab
// project (node tools/to-site.mjs --write there), so change them there and not here.
import fs from "node:fs";
import path from "node:path";
import { html } from "../../scripts/lib/html.mjs";
import { ROOT, url, abs } from "../../scripts/lib/paths.mjs";

const DIR = path.join(ROOT, "src/patchy-lab");
const keyOf = (item) => (item.synth ? "resynth" : item.wind ? "wind-generator" : item.roomverb ? "roomverb" : item.patch ? item.patch.key : null);

// They compile WebAssembly and keep recordings in the browser, so they have a policy of their own.
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' data: blob:; base-uri 'self'; object-src 'none'";

// The patcher has the whole window at /lab/patch-bay/; each instrument has a small page that is shown in a frame on its item's page.
export function patchyPages(ctx) {
  const { site } = ctx;
  return fs.readdirSync(DIR).filter((f) => f.endsWith(".html")).map((f) => {
    const key = f.replace(".html", ""), full = key === "index", item = ctx.items.find((i) => keyOf(i) === key);
    const at = full ? "/lab/patch-bay/" : `/patchy-lab/${key}/`, title = full ? "Patchy Lab" : `${item ? item.title : key} (instrument)`;
    const description = full ? `${site.name}'s browser instruments and effects, patched together.` : `${item ? item.title : key}, on its own.`;
    const head = html`<title>${title} — ${site.name}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${abs(at)}">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="theme-color" content="#000000">
<meta property="og:site_name" content="${site.name}">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${abs(at)}">
<meta property="og:image" content="${abs("/images/music/patch-bay.webp")}">
<link rel="icon" href="${url("/favicon.svg")}" type="image/svg+xml">`;
    const parts = { head: String(head), files: url("/patchy-lab/"), lab: url("/lab/") };
    return { path: at, noindex: !full, doc: fs.readFileSync(path.join(DIR, f), "utf8").replace(/\{\{(head|files|lab)\}\}/g, (_, k) => parts[k]) };
  });
}

// An item's instrument, on the item's page. The frame makes itself as high as what is in it.
export const patchyFrame = (item) => (keyOf(item) ? html`<iframe class="item__lab" src="${url(`/patchy-lab/${keyOf(item)}/`)}" title="${item.title}" allow="microphone; midi; autoplay; clipboard-write"></iframe>` : "");
