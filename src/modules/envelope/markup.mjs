// Envelope's window: the shape view and its five knobs.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const envBody = () => html`<div class="pb__mod"><canvas class="pb__modview" data-mod-view aria-hidden="true"></canvas><div class="pb__knobs">${pbknob("env-a", "Attack", 10)}${pbknob("env-d", "Decay", 35)}${pbknob("env-s", "Sustain", 60)}${pbknob("env-r", "Release", 40)}${pbknob("env-depth", "Depth", 80)}</div></div>`;
export default { ins: ["midi"], outs: ["mod"], util: true, body: envBody };
