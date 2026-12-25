import { html } from "../../scripts/lib/html.mjs";
import { url } from "../../scripts/lib/paths.mjs";
import { picture } from "../components/media.mjs";
import { pageHead, arrow } from "../components/ui.mjs";
import { synthSection, windSection, roomverbSection } from "./music.mjs";

// Lab: everything that runs in the browser (instruments, effects, games), gathered from the
// other sections. An item shows up here if its page has one built in.
const LABEL = { synth: "Instrument", wind: "Instrument", roomverb: "Effect", game: "Game" };
const kindOf = (i) => (i.synth ? "synth" : i.roomverb ? "roomverb" : i.wind ? "wind" : i.game ? "game" : null);
export const labItems = (items) =>
  items.filter((i) => kindOf(i) && i.hasPage).sort((a, b) => (a.labOrder ?? 99) - (b.labOrder ?? 99) || a.title.localeCompare(b.title));

function tile(item) {
  return html`<li class="lab-tile">
    <a class="lab-tile__media" href="${url(item.url)}" tabindex="-1" aria-hidden="true">${item.cover ? picture(item.cover, { sizes: "(max-width: 760px) 100vw, 50vw", alt: "" }) : ""}</a>
    <div class="lab-tile__body">
      <span class="lab-tile__kind mono">${LABEL[kindOf(item)]}</span>
      <a class="lab-tile__title" href="${url(item.url)}">${item.title}</a>
      ${item.summary ? html`<p class="lab-tile__sum">${item.summary}</p>` : ""}
      <a class="more mono" href="${url(item.url)}">Open ${arrow}</a>
    </div>
  </li>`;
}

export function labIndex(ctx) {
  const { site, items } = ctx;
  const list = labItems(items);
  const body = html`
${pageHead({ title: "Lab", lede: "Instruments, effects and games that run right here in the browser." })}
<div class="wrap-wide">
  <ul class="lab-grid">
    <li class="lab-tile">
      <a class="lab-tile__media" href="${url("/lab/patch-bay/")}" tabindex="-1" aria-hidden="true"><img src="${url("/images/music/patch-bay.png")}" alt="" loading="lazy"></a>
      <div class="lab-tile__body">
        <span class="lab-tile__kind mono">Studio</span>
        <a class="lab-tile__title" href="${url("/lab/patch-bay/")}">Patch bay</a>
        <p class="lab-tile__sum">All of them on one page: a sequencer and the Color Studio playing Resynth over MIDI, the Wind Generator, a delay, a filter and Roomverb, patched with cables and recorded.</p>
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
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle class="rv__rim" cx="24" cy="24" r="19"/><line class="rv__ptr" x1="24" y1="9" x2="24" y2="18" data-ac-pointer/></svg>
      <output class="rv__val" ${valAttr}="${name}"></output><span class="rv__lbl">${label}</span>
    </label>`;
const ATTR = { "audio-in": "data-pb-in", "audio-out": "data-pb-out", "midi-in": "data-pb-min", "midi-out": "data-pb-mout" };
const port = (kind, dir, name) => html`<button class="pb__jack pb__jack--${dir} pb__jack--${kind}" type="button" ${ATTR[kind + "-" + dir]}="${name}" aria-label="${name} ${kind === "midi" ? "MIDI " : ""}${dir}put" title="${kind === "midi" ? "MIDI " : "Audio "}${dir}"></button>`;
const win = (name, { ins = [], outs = [], body = "" }) => html`<div class="pb__win" data-pb-win="${name}">
    <div class="pb__win-head" data-pb-drag title="Drag to move">
      <span class="pb__ports">${ins.map((k) => port(k, "in", name))}</span>
      <span class="pb__win-name">${name}<i class="pb__dot" data-pb-live="${name}"></i></span>
      <span class="pb__ports">${outs.map((k) => port(k, "out", name))}</span>
    </div>
    <div class="pb__win-body">${body}</div>
  </div>`;
const seqPanel = () => html`<div class="seq" data-seq="Sequencer">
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
const avcPanel = () => html`<div class="avc" data-avc="Color Studio">
    <div class="seq__bar">
      <button class="rv__btn seq__play" type="button" data-avc-play aria-pressed="false">Play</button>
      <span class="avc__tools" role="group" aria-label="Shape">${[["square", "\u25a0"], ["circle", "\u25cf"], ["triangle", "\u25b2"], ["diamond", "\u25c6"]].map(([s, g], i) => html`<button class="rv__btn avc__tool" type="button" data-avc-shape="${s}" aria-pressed="${i === 0}" title="${s}">${g}</button>`)}</span>
      <span class="avc__swatches" role="group" aria-label="Colour">${["#d7263d", "#f28c28", "#f4c430", "#2e8b57", "#1b4f9c", "#efe6cd"].map((c, i) => html`<button class="avc__swatch" type="button" data-avc-color="${c}" aria-pressed="${i === 4}" aria-label="Colour ${c}"></button>`)}</span>
    </div>
    <canvas class="avc__canvas" data-avc-canvas aria-label="Draw shapes: click and drag right; click a shape to remove it"></canvas>
    <div class="seq__bar">
      <select class="rv__select" data-avc-key aria-label="Key"></select><select class="rv__select" data-avc-scale aria-label="Scale"></select>
      ${pbknob("voice", "Voice", 60, "data-avc-knob", "data-avc-val")}
      <span class="pb__grow"></span><button class="rv__btn" type="button" data-avc-clear>Clear</button>
    </div>
  </div>`;

export function patchBayPage(ctx) {
  const { site } = ctx;
  const body = html`
${pageHead({ title: "Patch bay", lede: "Every browser instrument and effect on one page. Drag windows by their title bars; drag from an output jack to an input jack to connect them." })}
<div class="wrap-wide pb-page">
  <section class="pb" data-patchbay aria-label="Patch bay">
    <div class="pb__bar">
      <span class="pb__name">Patch bay</span>
      <select class="rv__select pb__patch" data-pb-patch aria-label="Patch"></select>
      <button class="rv__btn seq__play" type="button" data-pb-play aria-pressed="false">Play</button>
      <label class="seq__bpm mono"><input class="rv__select" type="number" min="30" max="300" value="110" data-pb-bpm aria-label="Tempo"> BPM</label>
      <span class="pb__grow"></span>
      <span class="pb__legend mono"><i class="pb__key pb__key--audio"></i>Audio <i class="pb__key pb__key--midi"></i>MIDI</span>
      <button class="rv__btn" type="button" data-pb-reset title="Put the windows back where they started">Reset layout</button>
    </div>
    <p class="pb__hint mono">Outputs are on the right of each title bar, inputs on the left. Click a cable to remove it.</p>
  </section>
  <div class="pb__space" data-pb-space>
    <svg class="pb__cables" data-pb-cables aria-hidden="true"></svg>
    ${win("Sequencer", { outs: ["midi"], body: seqPanel() })}
    ${win("Color Studio", { ins: ["midi"], outs: ["midi", "audio"], body: avcPanel() })}
    ${win("Delay", { ins: ["audio"], outs: ["audio"], body: html`<div class="pb__knobs">${pbknob("delay-time", "Time", 45)}${pbknob("delay-fb", "Feedback", 40)}${pbknob("delay-mix", "Mix", 35)}</div>` })}
    ${win("Filter", { ins: ["audio"], outs: ["audio"], body: html`<div class="pb__knobs"><select class="rv__select pb__ftype" data-pb-ftype aria-label="Filter type"><option value="lowpass">Low-pass</option><option value="highpass">High-pass</option><option value="bandpass">Band-pass</option></select>${pbknob("filter-cut", "Cutoff", 70)}${pbknob("filter-res", "Res", 15)}</div>` })}
    ${win("Resynth", { ins: ["midi"], outs: ["audio"], body: synthSection() })}
    ${win("Wind Generator", { outs: ["audio"], body: windSection() })}
    ${win("Roomverb", { ins: ["audio"], outs: ["audio"], body: roomverbSection() })}
    ${win("Recorder", { ins: ["audio"], body: html`<div class="pb__rec"><button class="rv__btn" type="button" data-pb-rec aria-pressed="false">Rec</button><span class="mono pb__rec-time" data-pb-rec-time></span><a class="rv__btn" data-pb-rec-dl hidden>Download</a></div>` })}
    ${win("Output", { ins: ["audio"], body: html`<div class="pb__knobs">${pbknob("out-vol", "Volume", 80)}<canvas class="pb__meter" data-pb-meter aria-hidden="true"></canvas></div>` })}
  </div>
</div>`;
  return { path: "/lab/patch-bay/", section: "lab", theme: "dark", title: "Patch bay", description: `Patch ${site.name}'s browser instruments and effects together.`, body };
}
