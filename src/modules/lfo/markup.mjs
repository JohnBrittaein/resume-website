// LFO's window: the shape view, Rate and Depth, shape and sync.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const lfoBody = () => html`<div class="pb__mod"><canvas class="pb__modview" data-mod-view aria-hidden="true"></canvas><div class="pb__knobs">${pbknob("lfo-rate", "Rate", 40)}${pbknob("lfo-depth", "Depth", 50)}<div class="pb__mod-side"><select class="rv__select" data-lfo-shape aria-label="Shape"><option value="sine">Sine</option><option value="tri">Triangle</option><option value="square">Square</option><option value="saw">Saw</option><option value="sh">Random</option><option value="smooth">Smooth</option></select><button class="rv__btn" type="button" data-lfo-sync aria-pressed="false">Sync</button></div></div></div>`;
export default { outs: ["mod"], util: true, body: lfoBody };
