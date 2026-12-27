import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";

// Browser version of the Wind Generator (module.js here, assets in public/wind/), laid out like the Reaktor panel.
const wknob = (name, label, value, red = false) => html`<label class="wind__knob" data-ac-knob>
      <span class="wind__label${red ? " is-red" : ""}">${label}</span>
      <input class="wind__input" type="range" min="0" max="100" value="${value}" data-default="${value}" data-wind-param="${name}" aria-label="${label}">
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle class="wind__rim" cx="24" cy="24" r="21"/><circle class="wind__cap" cx="24" cy="24" r="16"/><line class="wind__ptr" x1="24" y1="8.5" x2="24" y2="17" data-ac-pointer/><circle class="wind__dot" cx="9" cy="39" r="1.4"/><circle class="wind__dot" cx="39" cy="39" r="1.4"/></svg>
    </label>`;
const meterSegs = () => html`${Array.from({ length: 18 }, () => html`<i></i>`)}`;
export const windSection = () => html`<section class="wind" data-wind="${url("/wind/")}" aria-labelledby="wind-title">
  <div class="wind__grid">
    <div class="wind__head"><h2 class="wind__title" id="wind-title">&lt;Wind Generator&gt;</h2><p class="wind__stamp">Classified</p></div>
    <div class="wind__row wind__row--main">${wknob("air", "Air", 50)}${wknob("open", "Openness", 50)}${wknob("pitch", "Pitch", 50, true)}${wknob("body", "Body", 50)}</div>
    <div class="wind__turb">
      <span class="wind__turb-title">Turbulence</span>
      <div class="wind__turb-row">${wknob("speed", "Speed", 35)}<span class="wind__led" data-wind-led></span>${wknob("intensity", "Intensity", 45)}</div>
    </div>
    <div class="wind__screen">
      <div class="wind__meter" data-wind-meter>${meterSegs()}</div>
      <canvas class="wind__fan" data-wind-fan aria-label="Fan, spinning with the wind"></canvas>
      <div class="wind__meter" data-wind-meter>${meterSegs()}</div>
    </div>
    <div class="wind__row wind__row--io">${wknob("input", "Input", 80)}${wknob("width", "S Width", 70)}${wknob("output", "Output", 70)}</div>
    <div class="wind__foot">
      <span class="wind__on-wrap"><span class="wind__label">On</span><button class="wind__on" type="button" data-wind-on aria-pressed="false" aria-label="On"></button></span>
      <span class="wind__gov">Property of US Government</span>
      <select class="wind__snap" data-wind-snapshot aria-label="Preset"><option value="">Default</option>${["Windy Field", "Poorly Sealed Window", "Storms Coming", "Hurricane"].map((s) => html`<option>${s}</option>`)}</select>
      <button class="wind__color" type="button" data-wind-color data-color="pink" title="Pink noise" aria-label="Noise: pink"></button>
    </div>
  </div>
</section>`;
