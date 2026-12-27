// AV Color's panel.
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

const sel = (attr, label, opts) => html`<label class="avc__field"><span>${label}</span><select class="rv__select" ${attr} aria-label="${label}">${opts.map(([v, t]) => html`<option value="${v}">${t}</option>`)}</select></label>`;
export const avcPanel = () => html`<div class="avc" data-avc="AV Color">
    <div class="seq__bar">
      <button class="rv__btn seq__play" type="button" data-avc-play aria-pressed="false">Play</button>
      <select class="rv__select avc__piece" data-avc-piece aria-label="Piece"></select>
      <input type="file" accept=".json,application/json" data-avc-file hidden>
      <select class="rv__select" data-avc-key aria-label="Key"></select><select class="rv__select avc__scale" data-avc-scale aria-label="Scale"></select>
    </div>
    <canvas class="avc__canvas" data-avc-canvas aria-label="The piece: click to send the play line there"></canvas>
    <div class="avc__tabs" role="tablist">
      <button class="avc__tabbtn" type="button" role="tab" data-avc-tabbtn="connect" aria-selected="true">Connect</button>
      <button class="avc__tabbtn" type="button" role="tab" data-avc-tabbtn="midi" aria-selected="false">MIDI</button>
      <button class="avc__tabbtn" type="button" role="tab" data-avc-tabbtn="play" aria-selected="false">Play</button>
    </div>
    <div class="avc__tab" data-avc-tab="connect" role="tabpanel">
      <div class="avc__conns" data-avc-conns></div>
      <button class="rv__btn avc__add" type="button" data-avc-add>+ Connection</button>
    </div>
    <div class="avc__tab" data-avc-tab="midi" role="tabpanel" hidden>
      <div class="avc__fields">
        ${sel("data-avc-in", "Notes in", [["animate", "animate the shapes"], ["jump", "jump to a phrase"], ["light", "light exact pitches"], ["input", "source only"]])}
        <label class="avc__field"><span>Knob CCs from</span><input class="rv__select avc__num" type="number" min="0" max="120" data-avc-cc aria-label="First knob CC"></label>
        ${sel("data-avc-send", "Notes out", [["on", "on"], ["off", "off"]])}
        ${sel("data-avc-by", "Channels", [["voice", "one per voice"], ["phrase", "one per phrase"], ["one", "all on 1"]])}
      </div>
      <div class="avc__knobrow">${[1, 2, 3, 4, 5, 6, 7, 8].map((i) => pbknob("k" + i, "Knob " + i, 0, "data-avc-k", "data-avc-kv"))}${pbknob("voice", "Voice", 60, "data-avc-knob", "data-avc-val")}</div>
    </div>
    <div class="avc__tab" data-avc-tab="play" role="tabpanel" hidden>
      <div class="avc__fields">
        <label class="avc__field"><span>Plays by</span><select class="rv__select" data-avc-mode aria-label="How it plays"></select></label>
        ${sel("data-avc-dir", "Direction", [["lr", "left to right"], ["rl", "right to left"], ["tb", "top to bottom"], ["bt", "bottom to top"]])}
        ${sel("data-avc-end", "At the end", [["loop", "loop"], ["bounce", "bounce"], ["once", "stop"]])}
        ${sel("data-avc-lines", "Play lines", [["1", "1"], ["2", "2 (canon)"], ["3", "3"], ["4", "4"]])}
        <label class="avc__field"><span>Line gap (beats)</span><input class="rv__select avc__num" type="number" min="0.5" step="0.5" data-avc-gap aria-label="Line gap"></label>
      </div>
    </div>
  </div>`;
