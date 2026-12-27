// Tape Loop's window: the loop, head buttons, splice, sync and four knobs (head positions in hidden inputs, so patches keep them).
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const tlBody = () => html`<div class="pb__tl">
    <canvas class="pb__tl-view" data-tl-view aria-hidden="true"></canvas>
    <div class="pb__tl-row"><div class="pb__fkeys pb__tl-heads" data-tl-heads role="group" aria-label="Playback heads">${[0, 1, 2, 3].map((h) => html`<button type="button" data-h="${h}" aria-pressed="${h < 2}" title="Head ${h + 1}" aria-label="Head ${h + 1}">${h + 1}</button>`)}</div><button class="pb__fkeys-b pb__tl-splice" type="button" data-tl-splice title="Splice a fresh loop" aria-label="Splice a fresh loop"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="6" r="2.4"/><circle cx="5" cy="14" r="2.4"/><path d="M7 7.3 17 15M7 12.7 17 5"/></svg></button><button class="pb__tl-splice pb__sync" type="button" data-tl-syncb aria-pressed="false" title="Sync to the tempo" aria-label="Sync to the tempo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 12 4-4"/><path d="m9 5.5 1-1a3.5 3.5 0 0 1 5 5l-1 1"/><path d="m11 14.5-1 1a3.5 3.5 0 0 1-5-5l1-1"/></svg></button><select data-tl-sync aria-label="Sync" hidden><option value="off">Off</option><option value="on">On</option></select></div>
    ${[[36, "on"], [72, "on"], [92, "off"], [54, "off"]].map(([p, o], h) => html`<input type="range" min="3" max="100" value="${p}" aria-label="Head ${h + 1}" data-tl-pos="${h}" hidden><select aria-label="Head ${h + 1} on" data-tl-on="${h}" hidden><option value="on"${o === "on" ? " selected" : ""}>On</option><option value="off"${o === "off" ? " selected" : ""}>Off</option></select>`)}
    <div class="pb__knobs">${pbknob("tl-len", "Length", 55)}${pbknob("tl-fb", "Feedback", 45)}${pbknob("tl-age", "Age", 30)}${pbknob("tl-mix", "Mix", 35)}</div>
  </div>`;
export default { ins: ["audio"], outs: ["audio"], util: true, body: tlBody };
