// What the modules' window markup shares: the patcher's knob (a range input under a drawn knob).
import { html } from "../../scripts/lib/html.mjs";

export const pbknob = (name, label, value, attr = "data-pb-knob", valAttr = "data-pb-val") => html`<label class="rv__knob pb__knob" ${attr}="${name}" data-ac-knob>
      <input class="wind__input" type="range" min="0" max="100" value="${value}" data-default="${value}" aria-label="${label}">
      <svg viewBox="0 0 48 48" aria-hidden="true"><path class="pb__track" d="M 9.86 38.14 A 20 20 0 1 1 38.14 38.14"/><path class="pb__arc" d="" data-ac-arc/><circle class="pb__skirt" cx="24" cy="24" r="16.5"/><circle class="pb__knurl" cx="24" cy="24" r="15.4"/><circle class="rv__rim" cx="24" cy="24" r="12"/><line class="rv__ptr" x1="24" y1="13.5" x2="24" y2="20" data-ac-pointer/></svg>
      <output class="rv__val" ${valAttr}="${name}"></output><span class="rv__lbl">${label}</span>
    </label>`;
