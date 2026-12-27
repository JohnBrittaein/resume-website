// Scope's window: the CRT, display buttons and the source probe.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";

const scopeBody = () => html`<div class="pb__scope">
    <div class="pb__crt"><canvas class="pb__scope-view" data-scope aria-hidden="true"></canvas></div>
    <div class="pb__scope-btns">
      <div class="pb__keys" data-scope-mode role="group" aria-label="Display">
        <button type="button" data-v="wave" aria-pressed="true" title="Wave" aria-label="Wave"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 10c2-6 4-6 6 0s4 6 6 0 3-4 4-3"/></svg></button>
        <button type="button" data-v="dual" aria-pressed="false" title="Left and right" aria-label="Left and right"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6c2-3 3.5-3 5 0s3.5 3 5 0 3.5-3 6 0"/><path d="M2 14c2-3 3.5-3 5 0s3.5 3 5 0 3.5-3 6 0"/></svg></button>
        <button type="button" data-v="xy" aria-pressed="false" title="X / Y" aria-label="X / Y"><svg viewBox="0 0 20 20" aria-hidden="true"><ellipse cx="10" cy="10" rx="3.5" ry="7" transform="rotate(20 10 10)"/><path d="M10 2v16M2 10h16" opacity=".4"/></svg></button>
        <button type="button" data-v="spectrum" aria-pressed="false" title="Spectrum" aria-label="Spectrum"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17V11M7 17V6M11 17V9M15 17V12M18 17v-3"/></svg></button>
      </div>
      <button class="pb__probe pb__probe--quiet" type="button" data-scope-src title="What the scope shows" aria-haspopup="true"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17l5-5"/><path d="M7 9.5l3.5 3.5 6-6-3.5-3.5z"/></svg><span data-scope-srcname>Input</span></button>
      <div class="pb__srcpop" data-scope-pop hidden></div>
    </div>
  </div>`;
export default { ins: ["audio"], outs: ["audio"], util: true, settings: true, body: scopeBody };
