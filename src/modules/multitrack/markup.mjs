// The tape decks' panel (mode "multi" for Multitrack, "cassette" for Cassette).
import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";
import { pbknob } from "../markup.mjs";

export const tapePanel = (mode) => html`<div class="mt mt--${mode}" data-tape="${url("/tape/")}" data-tape-mode="${mode}">
    ${mode === "multi" ? html`<div class="mt__strips" data-tape-strips></div>` : ""}
    <div class="tape">
      <canvas class="tape__deck" data-tape-deck aria-label="Cassette: tape counter and level"></canvas>
      <div class="tape__keys" role="group" aria-label="Transport">
        <button class="tape__key tape__key--rec" type="button" data-tape-rec aria-pressed="false" title="Record">\u25cf</button>
        <button class="tape__key" type="button" data-tape-play aria-pressed="false" title="Play">\u25b6</button>
        <button class="tape__key" type="button" data-tape-stop title="Stop">\u25a0</button>
        <button class="tape__key" type="button" data-tape-rew aria-pressed="false" title="Rewind">\u25c0\u25c0</button>
        <button class="tape__key" type="button" data-tape-rev aria-pressed="false" title="Reverse">\u21c4</button>
        <button class="tape__key" type="button" data-tape-loop aria-pressed="false" title="Loop">\u27f2</button>
        <button class="tape__key tape__key--mon" type="button" data-tape-mon aria-pressed="false" title="Monitor">MON</button>
        <button class="tape__key" type="button" data-tape-eject title="Eject">\u23cf</button>
      </div>
      <div class="pb__knobs tape__knobs">${pbknob("speed", "Speed", 50, "data-tape-knob", "data-tape-val")}${pbknob("wow", "Wow", 25, "data-tape-knob", "data-tape-val")}${pbknob("drive", "Drive", 30, "data-tape-knob", "data-tape-val")}${pbknob("hiss", "Hiss", 15, "data-tape-knob", "data-tape-val")}</div>
        <div class="tape__aux">
          <button class="tape__ico" type="button" data-tape-undo title="Undo" aria-label="Undo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8h7a4 4 0 0 1 0 8H8"/><path d="M8 5 5 8l3 3"/></svg></button>
          ${mode === "multi" ? html`<button class="tape__ico" type="button" data-tape-bounce title="Bounce" aria-label="Bounce the mix to a new track"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3v4l5 4 5-4V3"/><path d="M10 11v6"/><path d="m7 14 3 3 3-3"/></svg></button>` : ""}
          <button class="tape__ico" type="button" data-tape-sync aria-pressed="false" title="Sync with the transport" aria-label="Sync with the transport"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 12 4-4"/><path d="m9 5.5 1-1a3.5 3.5 0 0 1 5 5l-1 1"/><path d="m11 14.5-1 1a3.5 3.5 0 0 1-5-5l1-1"/></svg></button>
          <button class="tape__ico" type="button" data-tape-dub aria-pressed="false" title="Overdub" aria-label="Overdub"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 3 7 3.5-7 3.5-7-3.5z"/><path d="m3 10 7 3.5 7-3.5"/><path d="m3 13.5 7 3.5 7-3.5"/></svg></button>
          <button class="tape__ico" type="button" data-tape-count aria-pressed="false" title="Count-in" aria-label="Count-in"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 15v-2M7.5 15v-4.5M12 15V8M16.5 15V5"/></svg></button>
          <button class="tape__ico" type="button" data-tape-click aria-pressed="false" title="Click" aria-label="Click"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 3h5l3 14h-11z"/><path d="m10 13 4-7"/></svg></button>
          <button class="tape__ico" type="button" data-tape-in aria-pressed="false" title="Loop in" aria-label="Loop in"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4H5v12h3"/><path d="m10 7 4 3-4 3"/></svg></button>
          <button class="tape__ico" type="button" data-tape-out aria-pressed="false" title="Loop out" aria-label="Loop out"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4h3v12h-3"/><path d="m10 7-4 3 4 3"/></svg></button>
        </div>
    </div>
  </div>`;
