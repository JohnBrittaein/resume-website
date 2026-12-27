// The Sequencer's panel: transport, scale, the step grid, Gate and Swing.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

export const seqPanel = (name = "Sequencer") => html`<div class="seq" data-seq="${name}">
    <div class="seq__bar">
      <button class="rv__btn seq__play" type="button" data-seq-play aria-pressed="false">Play</button>
      <label class="seq__bpm mono"><input class="rv__select" type="number" min="30" max="300" value="110" data-seq-bpm aria-label="Tempo"> BPM</label>
      <select class="rv__select" data-seq-key aria-label="Key"></select>
      <select class="rv__select" data-seq-scale aria-label="Scale"></select>
      <button class="rv__btn" type="button" data-seq-octave="-1" aria-label="Octave down">\u2212</button><span class="mono seq__oct" data-seq-oct></span><button class="rv__btn" type="button" data-seq-octave="1" aria-label="Octave up">+</button>
    </div>
    <canvas class="seq__grid" data-seq-grid aria-label="Steps: click to add a note, shift-click for an accent"></canvas>
    <div class="seq__bar">
      ${pbknob("gate", "Gate", 60, "data-seq-knob", "data-seq-val")}${pbknob("swing", "Swing", 0, "data-seq-knob", "data-seq-val")}
      <span class="pb__grow"></span>
      <button class="rv__btn" type="button" data-seq-random>Random</button><button class="rv__btn" type="button" data-seq-clear>Clear</button>
    </div>
  </div>`;
