// Audio In's window: the input menu, gain, a meter and latency measurement.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const audioInBody = () => html`<div class="pb__ain"><select class="rv__select" data-pb-ain aria-label="Audio input"><option value="">Off</option><option value="default">Default input</option></select>${pbknob("ain-gain", "Gain", 50)}<div class="pb__ain-row"><canvas class="pb__ain-meter" data-pb-ain-meter aria-hidden="true"></canvas><button class="rv__btn pb__ibtn pb__cal" type="button" data-pb-cal title="Measure the input latency (a click from the speakers into the input)" aria-label="Measure input latency"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="11" r="6"/><path d="M10 11V7.5M8 2.5h4M15 5.5l1.2-1.2"/></svg></button><span class="mono pb__lat" data-pb-lat></span></div></div>`;
export default { outs: ["audio"], util: true, body: audioInBody };
