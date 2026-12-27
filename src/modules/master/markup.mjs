// Master's window: five knobs.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const masterBody = () => html`<div class="pb__knobs">${pbknob("m-low", "Low", 50)}${pbknob("m-air", "Air", 50)}${pbknob("m-glue", "Glue", 30)}${pbknob("m-width", "Width", 50)}${pbknob("m-drive", "Drive", 15)}</div>`;
export default { ins: ["audio"], outs: ["audio"], util: true, body: masterBody };
