import { html } from "../../scripts/lib/html.mjs";
import { url } from "../../scripts/lib/paths.mjs";
import { picture } from "../components/media.mjs";
import { pageHead, arrow } from "../components/ui.mjs";
import { synthSection, windSection, roomverbSection } from "./music.mjs";

// Lab: everything that runs in the browser (instruments, effects, games), gathered from the
// other sections. An item shows up here if its page has one built in.
const LABEL = { synth: "Instrument", wind: "Instrument", roomverb: "Effect", game: "Game" };
const kindOf = (i) => (i.synth ? "synth" : i.roomverb ? "roomverb" : i.wind ? "wind" : i.patch ? "patch" : i.game ? "game" : null);
export const labItems = (items) =>
  items.filter((i) => kindOf(i) && i.hasPage).sort((a, b) => (a.labOrder ?? 99) - (b.labOrder ?? 99) || a.title.localeCompare(b.title));

function tile(item) {
  return html`<li class="lab-tile">
    <a class="lab-tile__media" href="${url(item.url)}" tabindex="-1" aria-hidden="true">${item.cover ? picture(item.cover, { sizes: "(max-width: 760px) 100vw, 50vw", alt: "" }) : ""}</a>
    <div class="lab-tile__body">
      <span class="lab-tile__kind mono">${item.labKind || LABEL[kindOf(item)]}</span>
      <a class="lab-tile__title" href="${url(item.url)}">${item.title}</a>
      <a class="more mono" href="${url(item.url)}">Open ${arrow}</a>
    </div>
  </li>`;
}

export function labIndex(ctx) {
  const { site, items } = ctx;
  const list = labItems(items);
  const body = html`
${pageHead({ title: "Lab" })}
<div class="wrap-wide">
  <ul class="lab-grid">
    <li class="lab-tile">
      <a class="lab-tile__media" href="${url("/lab/patch-bay/")}" tabindex="-1" aria-hidden="true"><img src="${url("/images/music/patch-bay.webp")}" alt="" loading="lazy" width="1360" height="820"></a>
      <div class="lab-tile__body">
        <span class="lab-tile__kind mono">Studio</span>
        <a class="lab-tile__title" href="${url("/lab/patch-bay/")}">Patchy Lab</a>
        <a class="more mono" href="${url("/lab/patch-bay/")}">Open ${arrow}</a>
      </div>
    </li>
    ${list.map(tile)}
  </ul>
</div>`;
  return {
    path: "/lab/",
    section: "lab",
    theme: "dark",
    title: "Lab",
    description: `Browser instruments, effects and games by ${site.name}.`,
    body,
  };
}

// ---------- patch bay ----------
const pbknob = (name, label, value, attr = "data-pb-knob", valAttr = "data-pb-val") => html`<label class="rv__knob pb__knob" ${attr}="${name}" data-ac-knob>
      <input class="wind__input" type="range" min="0" max="100" value="${value}" data-default="${value}" aria-label="${label}">
      <svg viewBox="0 0 48 48" aria-hidden="true"><path class="pb__track" d="M 9.86 38.14 A 20 20 0 1 1 38.14 38.14"/><path class="pb__arc" d="" data-ac-arc/><circle class="pb__skirt" cx="24" cy="24" r="16.5"/><circle class="pb__knurl" cx="24" cy="24" r="15.4"/><circle class="rv__rim" cx="24" cy="24" r="12"/><line class="rv__ptr" x1="24" y1="13.5" x2="24" y2="20" data-ac-pointer/></svg>
      <output class="rv__val" ${valAttr}="${name}"></output><span class="rv__lbl">${label}</span>
    </label>`;
const ATTR = { "audio-in": "data-pb-in", "audio-out": "data-pb-out", "midi-in": "data-pb-min", "midi-out": "data-pb-mout", "mod-out": "data-pb-modout" };
const port = (kind, dir, name) => html`<button class="pb__jack pb__jack--${dir} pb__jack--${kind}" type="button" ${ATTR[kind + "-" + dir]}="${name}" aria-label="${name} ${kind === "midi" ? "MIDI " : kind === "mod" ? "modulation " : ""}${dir}put" title="${kind === "midi" ? "MIDI " : kind === "mod" ? "Mod " : "Audio "}${dir}"></button>`;
const win = (name, { type = name, ins = [], outs = [], body = "", closable = true, sends = false, settings = false, util = false }) => html`<div class="pb__win${util ? " pb__win--util" : ""}" data-pb-win="${name}" data-pb-type="${type}">
    <div class="pb__win-head" data-pb-drag>
      <span class="pb__ports">${ins.map((k) => port(k, "in", name))}</span>
      <span class="pb__win-name">${name}<i class="pb__dot" data-pb-live="${name}"></i></span>
      <span class="pb__ctl"><button class="pb__ctl-b pb__power" type="button" data-pb-power aria-pressed="true" aria-label="${name} power" title="On / off"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.3 5.6a6 6 0 1 0 7.4 0"/><path d="M10 3v6.5"/></svg></button>${settings ? html`<button class="pb__ctl-b pb__ctl-set" type="button" data-mod-set aria-pressed="false" aria-label="${name} settings" title="Settings"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="2.4"/><path d="M8.6 2.5h2.8l.4 2.1 1.5.8 2-.8 1.4 2.4-1.6 1.4v1.7l1.6 1.4-1.4 2.4-2-.8-1.5.8-.4 2.1H8.6l-.4-2.1-1.5-.8-2 .8-1.4-2.4 1.6-1.4V9.2L3.3 7.8l1.4-2.4 2 .8 1.5-.8z"/></svg></button>` : ""}<button class="pb__ctl-b" type="button" data-pb-fold aria-pressed="false" aria-label="Fold ${name}">\u2013</button>${closable ? html`<button class="pb__ctl-b" type="button" data-pb-close aria-label="Close ${name}">\u00d7</button>` : ""}</span>
      <span class="pb__ports">${sends ? html`<button class="pb__jack pb__jack--out pb__jack--audio pb__jack--send" type="button" data-pb-out="${name} Send" aria-label="${name} send output" title="Send"></button>` : ""}${outs.map((k) => port(k, "out", name))}</span>
    </div>
    <div class="pb__win-body">${body}</div>
  </div>`;
const seqPanel = (name = "Sequencer") => html`<div class="seq" data-seq="${name}">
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
const sel = (attr, label, opts) => html`<label class="avc__field"><span>${label}</span><select class="rv__select" ${attr} aria-label="${label}">${opts.map(([v, t]) => html`<option value="${v}">${t}</option>`)}</select></label>`;
const avcPanel = () => html`<div class="avc" data-avc="AV Color">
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

const tapePanel = (mode) => html`<div class="mt mt--${mode}" data-tape="${url("/tape/")}" data-tape-mode="${mode}">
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
const audioInBody = () => html`<div class="pb__ain"><select class="rv__select" data-pb-ain aria-label="Audio input"><option value="">Off</option><option value="default">Default input</option></select>${pbknob("ain-gain", "Gain", 50)}<div class="pb__ain-row"><canvas class="pb__ain-meter" data-pb-ain-meter aria-hidden="true"></canvas><button class="rv__btn pb__ibtn pb__cal" type="button" data-pb-cal title="Measure the input latency (a click from the speakers into the input)" aria-label="Measure input latency"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="11" r="6"/><path d="M10 11V7.5M8 2.5h4M15 5.5l1.2-1.2"/></svg></button><span class="mono pb__lat" data-pb-lat></span></div></div>`;
const lfoBody = () => html`<div class="pb__mod"><canvas class="pb__modview" data-mod-view aria-hidden="true"></canvas><div class="pb__knobs">${pbknob("lfo-rate", "Rate", 40)}${pbknob("lfo-depth", "Depth", 50)}<div class="pb__mod-side"><select class="rv__select" data-lfo-shape aria-label="Shape"><option value="sine">Sine</option><option value="tri">Triangle</option><option value="square">Square</option><option value="saw">Saw</option><option value="sh">Random</option><option value="smooth">Smooth</option></select><button class="rv__btn" type="button" data-lfo-sync aria-pressed="false">Sync</button></div></div></div>`;
const envBody = () => html`<div class="pb__mod"><canvas class="pb__modview" data-mod-view aria-hidden="true"></canvas><div class="pb__knobs">${pbknob("env-a", "Attack", 10)}${pbknob("env-d", "Decay", 35)}${pbknob("env-s", "Sustain", 60)}${pbknob("env-r", "Release", 40)}${pbknob("env-depth", "Depth", 80)}</div></div>`;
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
const masterBody = () => html`<div class="pb__knobs">${pbknob("m-low", "Low", 50)}${pbknob("m-air", "Air", 50)}${pbknob("m-glue", "Glue", 30)}${pbknob("m-width", "Width", 50)}${pbknob("m-drive", "Drive", 15)}</div>`;
const delayBody = () => html`<div class="pb__knobs">${pbknob("delay-time", "Time", 45)}${pbknob("delay-fb", "Feedback", 40)}${pbknob("delay-tone", "Tone", 55)}${pbknob("delay-mix", "Mix", 35)}</div>`;
const fIcon = (d) => html`<svg viewBox="0 0 24 14" aria-hidden="true"><path d="${d}"/></svg>`;
const filterBody = () => html`<div class="pb__filter"><div class="pb__fkeys" data-pb-fkeys role="group" aria-label="Filter type"><button type="button" data-v="lowpass" aria-pressed="true" title="Low-pass" aria-label="Low-pass">${fIcon("M1 4h12c4 0 6 2 9 9")}</button><button type="button" data-v="highpass" aria-pressed="false" title="High-pass" aria-label="High-pass">${fIcon("M2 13c3-7 5-9 9-9h12")}</button><button type="button" data-v="bandpass" aria-pressed="false" title="Band-pass" aria-label="Band-pass">${fIcon("M1 13c4-1 7-9 11-9s7 8 11 9")}</button></div><select class="pb__ftype-hidden" data-pb-ftype aria-label="Filter type" hidden><option value="lowpass">Low-pass</option><option value="highpass">High-pass</option><option value="bandpass">Band-pass</option></select><div class="pb__knobs">${pbknob("filter-cut", "Cutoff", 70)}${pbknob("filter-res", "Res", 15)}${pbknob("filter-drive", "Drive", 15)}</div></div>`;
const tlBody = () => html`<div class="pb__tl">
    <canvas class="pb__tl-view" data-tl-view aria-hidden="true"></canvas>
    <div class="pb__tl-row"><div class="pb__fkeys pb__tl-heads" data-tl-heads role="group" aria-label="Playback heads">${[0, 1, 2, 3].map((h) => html`<button type="button" data-h="${h}" aria-pressed="${h < 2}" title="Head ${h + 1}" aria-label="Head ${h + 1}">${h + 1}</button>`)}</div><button class="pb__fkeys-b pb__tl-splice" type="button" data-tl-splice title="Splice a fresh loop" aria-label="Splice a fresh loop"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="6" r="2.4"/><circle cx="5" cy="14" r="2.4"/><path d="M7 7.3 17 15M7 12.7 17 5"/></svg></button><button class="pb__tl-splice pb__sync" type="button" data-tl-syncb aria-pressed="false" title="Sync to the tempo" aria-label="Sync to the tempo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 12 4-4"/><path d="m9 5.5 1-1a3.5 3.5 0 0 1 5 5l-1 1"/><path d="m11 14.5-1 1a3.5 3.5 0 0 1-5-5l1-1"/></svg></button><select data-tl-sync aria-label="Sync" hidden><option value="off">Off</option><option value="on">On</option></select></div>
    ${[[36, "on"], [72, "on"], [92, "off"], [54, "off"]].map(([p, o], h) => html`<input type="range" min="3" max="100" value="${p}" aria-label="Head ${h + 1}" data-tl-pos="${h}" hidden><select aria-label="Head ${h + 1} on" data-tl-on="${h}" hidden><option value="on"${o === "on" ? " selected" : ""}>On</option><option value="off"${o === "off" ? " selected" : ""}>Off</option></select>`)}
    <div class="pb__knobs">${pbknob("tl-len", "Length", 55)}${pbknob("tl-fb", "Feedback", 45)}${pbknob("tl-age", "Age", 30)}${pbknob("tl-mix", "Mix", 35)}</div>
  </div>`;
const bnBody = () => html`<div class="pb__bn">
    <canvas class="pb__bn-view" data-bn-view aria-hidden="true"></canvas>
    <div class="pb__tl-row"><div class="pb__fkeys" data-bn-dir role="group" aria-label="Direction"><button type="button" data-v="fall" aria-pressed="true" title="Fall" aria-label="Fall"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="4.5" r="2.5"/><path d="M10 9v8M7 14l3 3 3-3"/></svg></button><button type="button" data-v="rise" aria-pressed="false" title="Rise" aria-label="Rise"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="15.5" r="2.5"/><path d="M10 11V3M7 6l3-3 3 3"/></svg></button></div><select data-bn-dirsel aria-label="Direction" hidden><option value="fall">Fall</option><option value="rise">Rise</option></select><button class="pb__tl-splice pb__sync" type="button" data-bn-syncb aria-pressed="false" title="Sync to the tempo" aria-label="Sync to the tempo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 12 4-4"/><path d="m9 5.5 1-1a3.5 3.5 0 0 1 5 5l-1 1"/><path d="m11 14.5-1 1a3.5 3.5 0 0 1-5-5l1-1"/></svg></button><select data-bn-sync aria-label="Sync" hidden><option value="off">Off</option><option value="on">On</option></select></div>
    <div class="pb__knobs">${pbknob("bn-drop", "Drop", 50)}${pbknob("bn-e", "Bounce", 60)}${pbknob("bn-tilt", "Tilt", 50)}${pbknob("bn-mix", "Mix", 35)}</div>
  </div>`;
// modules there can be more than one of: each has a template the page makes new windows from
const MODULES = {
  "Audio In": { outs: ["audio"], util: true, body: audioInBody },
  LFO: { outs: ["mod"], util: true, body: lfoBody },
  Envelope: { ins: ["midi"], outs: ["mod"], util: true, body: envBody },
  Scope: { ins: ["audio"], outs: ["audio"], util: true, settings: true, body: scopeBody },
  Sequencer: { outs: ["midi"], body: (n) => seqPanel(n) },
  Resynth: { ins: ["midi"], outs: ["midi", "audio"], body: () => synthSection() },
  "Wind Generator": { outs: ["audio"], body: () => windSection() },
  Roomverb: { ins: ["audio"], outs: ["audio"], body: () => roomverbSection() },
  Master: { ins: ["audio"], outs: ["audio"], util: true, body: masterBody },
  Delay: { ins: ["audio"], outs: ["audio"], util: true, body: delayBody },
  Filter: { ins: ["audio"], outs: ["audio"], util: true, body: filterBody },
  "Tape Loop": { ins: ["audio"], outs: ["audio"], util: true, body: tlBody },
  Bounce: { ins: ["audio"], outs: ["audio"], util: true, body: bnBody },
  Multitrack: { ins: ["audio"], outs: ["audio"], sends: true, settings: true, body: () => tapePanel("multi") },
  Cassette: { ins: ["audio"], outs: ["audio"], settings: true, body: () => tapePanel("cassette") },
};
const modWin = (type, name = type) => win(name, { type, ...MODULES[type], body: MODULES[type].body(name) });

// The patcher, as on /lab/patch-bay/ (all windows) or embedded on a module's own page: a few windows, its own
// starting patch (def) and its own saved layout (key)
export function patchLab({ key = "", def = null, windows = null, solo = false } = {}) {
  const full = !windows, has = (n) => full || windows.includes(n);
  return html`  <section class="pb" data-patchbay aria-label="Patchy Lab"${solo ? html` data-pb-solo` : ""}${key ? html` data-pb-key="${key}"` : ""}${def ? html` data-pb-default="${JSON.stringify(def)}"` : ""}>
    <div class="pb__bar">
      <span class="pb__name">Patchy Lab</span>
      <select class="rv__select pb__patch" data-pb-patch aria-label="Patch"></select>
      <button class="rv__btn pb__ibtn pb__allpower" type="button" data-pb-allpower aria-pressed="true" title="Everything on / off" aria-label="Everything on or off"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.3 5.6a6 6 0 1 0 7.4 0"/><path d="M10 3v6.5"/></svg></button>
      <button class="rv__btn seq__play" type="button" data-pb-play aria-pressed="false">Play</button>
      <label class="seq__bpm mono"><input class="rv__select" type="number" min="30" max="300" value="110" data-pb-bpm aria-label="Tempo"> BPM</label>
      <span class="pb__grow"></span>
      <button class="rv__btn pb__addbtn" type="button" data-pb-pal aria-pressed="false" title="Click a module to add it, or drag it where you want it (or double-click the workspace)">+ Module</button>
      <select class="rv__select pb__add" data-pb-add aria-label="Add a module" hidden></select>
      <button class="rv__btn pb__ibtn" type="button" data-pb-render aria-pressed="false" title="Render stems" aria-label="Render stems"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7"/><circle class="dot" cx="10" cy="10" r="3"/></svg></button>
      <button class="rv__btn pb__ibtn" type="button" data-pb-share title="Copy a link to this patch" aria-label="Copy a link to this patch"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5.5" cy="10" r="2"/><circle cx="14.5" cy="5" r="2"/><circle cx="14.5" cy="15" r="2"/><path d="m7.3 9 5.4-3M7.3 11l5.4 3"/></svg></button>
      <button class="rv__btn pb__ibtn" type="button" data-pb-undo title="Undo" aria-label="Undo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8h7a4 4 0 0 1 0 8H8"/><path d="M8 5 5 8l3 3"/></svg></button>
      <button class="rv__btn pb__ibtn" type="button" data-pb-rack disabled title="Save the selected modules as a rack (shift-click titles to select)" aria-label="Save as rack"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="1.5"/><path d="M3 8h14M3 12.5h14"/><circle class="dot" cx="5.5" cy="5.5" r=".8"/><circle class="dot" cx="5.5" cy="10.2" r=".8"/><circle class="dot" cx="5.5" cy="14.8" r=".8"/></svg></button>
      <button class="rv__btn" type="button" data-pb-tidy>Tidy</button>
      <button class="rv__btn pb__ibtn" type="button" data-pb-learn aria-pressed="false" title="MIDI learn" aria-label="MIDI learn"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><circle class="dot" cx="5.8" cy="9.2" r="1.1"/><circle class="dot" cx="14.2" cy="9.2" r="1.1"/><circle class="dot" cx="7.4" cy="13" r="1.1"/><circle class="dot" cx="12.6" cy="13" r="1.1"/><circle class="dot" cx="10" cy="6.2" r="1.1"/></svg></button>
      <button class="rv__btn pb__ibtn" type="button" data-pb-settings aria-pressed="false" title="Settings" aria-label="Settings"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="2.4"/><path d="M8.6 2.5h2.8l.4 2.1 1.5.8 2-.8 1.4 2.4-1.6 1.4v1.7l1.6 1.4-1.4 2.4-2-.8-1.5.8-.4 2.1H8.6l-.4-2.1-1.5-.8-2 .8-1.4-2.4 1.6-1.4V9.2L3.3 7.8l1.4-2.4 2 .8 1.5-.8z"/></svg></button>
    </div>
  </section>
  <svg class="pb__defs" aria-hidden="true" focusable="false"><defs><radialGradient id="pbCap" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#7a7a84"/><stop offset="0.45" stop-color="#34343b"/><stop offset="1" stop-color="#121216"/></radialGradient></defs></svg>
  <div class="pb__space" data-pb-space data-dsp="${url("/dsp/")}">
    <svg class="pb__cables" data-pb-cables aria-hidden="true"></svg>
    <svg class="pb__cables pb__cables--top" data-pb-cables-top aria-hidden="true"></svg>
    ${has("Sequencer") ? modWin("Sequencer") : ""}
    ${!has("AV Color") ? "" : win("AV Color", { ins: ["midi"], outs: ["midi", "audio"], body: avcPanel() })}
    ${has("Master") ? modWin("Master") : ""}
    ${has("Audio In") ? modWin("Audio In") : ""}
    ${has("LFO") ? modWin("LFO") : ""}
    ${has("Delay") ? modWin("Delay") : ""}
    ${has("Filter") ? modWin("Filter") : ""}
    ${has("Resynth") ? modWin("Resynth") : ""}
    ${has("Wind Generator") ? modWin("Wind Generator") : ""}
    ${has("Roomverb") ? modWin("Roomverb") : ""}
    ${has("Multitrack") ? modWin("Multitrack") : ""}
    ${full ? "" : windows.filter((n) => MODULES[n] && !["Sequencer", "Master", "Audio In", "LFO", "Delay", "Filter", "Resynth", "Wind Generator", "Roomverb", "Multitrack"].includes(n)).map((n) => modWin(n))}
    ${!full ? "" : win("MIDI In", { outs: ["midi"], util: true, body: html`<div class="pb__midi"><select class="rv__select" data-pb-midiin aria-label="MIDI input device"><option value="">Choose a device\u2026</option></select><i class="pb__act" data-pb-midiin-act></i></div>` })}
    ${!full ? "" : win("MIDI Out", { ins: ["midi"], util: true, body: html`<div class="pb__midi"><select class="rv__select" data-pb-midiout aria-label="MIDI output device"><option value="">Choose a device\u2026</option></select><i class="pb__act" data-pb-midiout-act></i></div>` })}
    ${win("Output", { ins: ["audio"], closable: false, util: true, body: html`<div class="pb__out">
      <div class="mt__slot pb__oslot" data-pb-ofader tabindex="0" role="slider" aria-label="Volume" aria-valuemin="0" aria-valuemax="100" aria-valuenow="80"><i class="mt__cap"></i></div>
      <canvas class="pb__meter" data-pb-meter aria-hidden="true"></canvas>
      <output class="pb__outval mono" data-pb-outval></output>
      <output class="pb__outval pb__lufs mono" data-pb-lufs title="Loudness, the last 3 seconds">\u2013 LUFS</output>
      <output class="pb__outval pb__clipst mono" data-pb-clipst title="The master limiter's gain reduction; CLIP when the final soft clip is reached"></output>
      <input type="range" min="0" max="100" value="80" data-default="80" data-pb-outvol aria-label="Volume level" hidden>
    </div>` })}
  </div>
  ${Object.keys(MODULES).map((t) => html`<template data-pb-tpl="${t}">${modWin(t, "__PBNAME__")}</template>`)}
`;
}

export function patchBayPage(ctx) {
  const { site } = ctx;
  const body = html`
${pageHead({ title: "Patchy Lab" })}
<div class="wrap-wide pb-page">
  ${patchLab()}
</div>`;
  return { path: "/lab/patch-bay/", section: "lab", theme: "dark", title: "Patchy Lab", description: `${site.name}'s browser instruments and effects, patched together.`, body };
}
