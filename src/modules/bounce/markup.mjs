// Bounce's window: the floor, Fall and Rise, sync and four knobs.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const bnBody = () => html`<div class="pb__bn">
    <canvas class="pb__bn-view" data-bn-view aria-hidden="true"></canvas>
    <div class="pb__tl-row"><div class="pb__fkeys" data-bn-dir role="group" aria-label="Direction"><button type="button" data-v="fall" aria-pressed="true" title="Fall" aria-label="Fall"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="4.5" r="2.5"/><path d="M10 9v8M7 14l3 3 3-3"/></svg></button><button type="button" data-v="rise" aria-pressed="false" title="Rise" aria-label="Rise"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="15.5" r="2.5"/><path d="M10 11V3M7 6l3-3 3 3"/></svg></button></div><select data-bn-dirsel aria-label="Direction" hidden><option value="fall">Fall</option><option value="rise">Rise</option></select><button class="pb__tl-splice pb__sync" type="button" data-bn-syncb aria-pressed="false" title="Sync to the tempo" aria-label="Sync to the tempo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 12 4-4"/><path d="m9 5.5 1-1a3.5 3.5 0 0 1 5 5l-1 1"/><path d="m11 14.5-1 1a3.5 3.5 0 0 1-5-5l1-1"/></svg></button><select data-bn-sync aria-label="Sync" hidden><option value="off">Off</option><option value="on">On</option></select></div>
    <div class="pb__knobs">${pbknob("bn-drop", "Drop", 50)}${pbknob("bn-e", "Bounce", 60)}${pbknob("bn-tilt", "Tilt", 50)}${pbknob("bn-mix", "Mix", 35)}</div>
  </div>`;
export default { ins: ["audio"], outs: ["audio"], util: true, body: bnBody };
