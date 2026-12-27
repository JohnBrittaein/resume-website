// Filter's window: type buttons and three knobs.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const fIcon = (d) => html`<svg viewBox="0 0 24 14" aria-hidden="true"><path d="${d}"/></svg>`;
const filterBody = () => html`<div class="pb__filter"><div class="pb__fkeys" data-pb-fkeys role="group" aria-label="Filter type"><button type="button" data-v="lowpass" aria-pressed="true" title="Low-pass" aria-label="Low-pass">${fIcon("M1 4h12c4 0 6 2 9 9")}</button><button type="button" data-v="highpass" aria-pressed="false" title="High-pass" aria-label="High-pass">${fIcon("M2 13c3-7 5-9 9-9h12")}</button><button type="button" data-v="bandpass" aria-pressed="false" title="Band-pass" aria-label="Band-pass">${fIcon("M1 13c4-1 7-9 11-9s7 8 11 9")}</button></div><select class="pb__ftype-hidden" data-pb-ftype aria-label="Filter type" hidden><option value="lowpass">Low-pass</option><option value="highpass">High-pass</option><option value="bandpass">Band-pass</option></select><div class="pb__knobs">${pbknob("filter-cut", "Cutoff", 70)}${pbknob("filter-res", "Res", 15)}${pbknob("filter-drive", "Drive", 15)}</div></div>`;
export default { ins: ["audio"], outs: ["audio"], util: true, body: filterBody };
