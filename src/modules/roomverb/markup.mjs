import { html } from "../../../scripts/lib/html.mjs";
import { url } from "../../../scripts/lib/paths.mjs";

// Roomverb (module.js here, the worker in public/roomverb/): draw a room, hear it.
const rvknob = (name, label, value, out) => html`<label class="rv__knob" data-rv-knob="${name}" data-ac-knob>
      <input class="wind__input" type="range" min="0" max="100" value="${value}" data-default="${value}" aria-label="${label}">
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle class="rv__rim" cx="24" cy="24" r="19"/><line class="rv__ptr" x1="24" y1="9" x2="24" y2="18" data-ac-pointer/></svg>
      <output class="rv__val" data-rv-${out}></output><span class="rv__lbl">${label}</span>
    </label>`;
export const roomverbSection = () => html`<section class="rv" data-roomverb="${url("/roomverb/")}" data-rv-audio="${url("/audiofiles/additive-resynthesis/")}" aria-labelledby="rv-title">
  <div class="rv__top">
    <h2 class="rv__name" id="rv-title">Roomverb</h2>
    <select class="rv__select rv__preset" data-rv-preset aria-label="Preset" title="Rooms: built-in and your own"></select>
    <input type="file" accept=".json,application/json" data-rv-import hidden>
    <span class="rv__grow"></span>
    <div class="rv__source">
      <button class="rv__btn" type="button" data-rv-live aria-pressed="true" title="Show the sound moving through the room">Show sound</button>
      <select class="rv__select" data-rv-source aria-label="Source"></select>
      <button class="rv__btn rv__play" type="button" data-rv-play aria-pressed="false">Play</button>
      <input type="file" accept="audio/*" data-rv-file hidden>
    </div>
  </div>
  <div class="rv__main">
    <div class="rv__planwrap">
      <canvas class="rv__plan" data-rv-plan aria-label="Floor plan"></canvas>
      <div class="rv__tools" role="toolbar" aria-label="Room tools">
        <button class="rv__tool" type="button" data-rv-tool="move" aria-pressed="true" title="Move corners, speakers, mics and objects"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3l11 6-5 1.5L8.5 16z"/></svg></button>
        <button class="rv__tool" type="button" data-rv-tool="wall" aria-pressed="false" title="Add a wall: click a wall and pull out a corner"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 16V4h7"/><path d="M10 4l6 6"/><rect x="14" y="8.5" width="3.5" height="3.5"/></svg></button>
        <button class="rv__tool" type="button" data-rv-tool="object" aria-pressed="false" title="Draw an object: drag a box"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7l6-3 6 3v7l-6 3-6-3z"/><path d="M4 7l6 3 6-3M10 10v7"/></svg></button>
        <button class="rv__tool" type="button" data-rv-tool="paint" aria-pressed="false" title="Paint a material onto a wall, the floor or an object"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 9l6-6 6 6-6 6z"/><path d="M15.5 12.5c0 1.5 1 2.2 1 3.2a1 1 0 0 1-2 0c0-1 1-1.7 1-3.2z"/></svg></button>
        <button class="rv__tool" type="button" data-rv-undo title="Undo" aria-label="Undo" disabled><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8h7a4 4 0 0 1 0 8H8"/><path d="M8 5 5 8l3 3"/></svg></button>
        <span class="rv__swatches" data-rv-swatches hidden></span>
      </div>
      <div class="rv__objbar" data-rv-objbar hidden>
        <span class="rv__objname" data-rv-objname></span>
        <label class="rv__objh"><span>Height</span><input type="range" min="0.2" max="6" step="0.1" data-rv-objh aria-label="Object height"><output data-rv-objhv></output></label>
        <button class="rv__btn" type="button" data-rv-objdel title="Remove the object">\u00d7</button>
      </div>
    </div>
    <div class="rv__side">
      <div class="rv__knobs">${rvknob("height", "Height", 30, "height")}${rvknob("furn", "Furnishing", 40, "furn")}${rvknob("pre", "Pre-delay", 8, "pre")}${rvknob("mix", "Mix", 45, "mix")}</div>
      <div class="rv__mats">
        <label class="rv__mat"><span>Walls</span><select class="rv__select" data-rv-mat="walls"></select></label>
        <label class="rv__mat"><span>Floor</span><select class="rv__select" data-rv-mat="floor"></select></label>
        <label class="rv__mat"><span>Ceiling</span><select class="rv__select" data-rv-mat="ceiling"></select></label>
        <div class="rv__mat"><span>Speakers</span><div class="rv__seg" data-rv-spk><button type="button" data-v="mono" aria-pressed="true">Mono</button><button type="button" data-v="stereo" aria-pressed="false">L \u00b7 R</button></div></div>
        <div class="rv__mat rv__mat--wide"><span>Mics</span><div class="rv__seg" data-rv-mic><button type="button" data-v="binaural" aria-pressed="true" title="Binaural: a head and two ears, for headphones">Head</button><button type="button" data-v="ortf" aria-pressed="false">ORTF</button><button type="button" data-v="ab" aria-pressed="false">Spaced</button><button type="button" data-v="split" aria-pressed="false">L \u00b7 R</button></div></div>
      </div>
      <dl class="rv__stats"><div><dt>Decay</dt><dd data-rv-rt></dd></div><div><dt>Volume</dt><dd data-rv-vol></dd></div><div><dt>Direct</dt><dd data-rv-echo></dd></div></dl>
      <div class="rv__irwrap">
        <canvas class="rv__ir" data-rv-ir aria-label="Impulse response: left channel above, right below"></canvas>
        <button class="rv__btn rv__hear" type="button" data-rv-hear-ir title="Play the room's impulse response">Hear the room</button>
      </div>
    </div>
  </div>
  <p class="rv__status mono" data-rv-status aria-live="polite"></p>
</section>`;
