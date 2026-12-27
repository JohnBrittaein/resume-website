// Delay's window: four knobs.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const delayBody = () => html`<div class="pb__knobs">${pbknob("delay-time", "Time", 45)}${pbknob("delay-fb", "Feedback", 40)}${pbknob("delay-tone", "Tone", 55)}${pbknob("delay-mix", "Mix", 35)}</div>`;
export default { ins: ["audio"], outs: ["audio"], util: true, body: delayBody };
