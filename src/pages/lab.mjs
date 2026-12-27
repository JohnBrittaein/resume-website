import { html } from "../../scripts/lib/html.mjs";
import { url } from "../../scripts/lib/paths.mjs";
import { picture } from "../components/media.mjs";
import { pageHead, arrow } from "../components/ui.mjs";
// each module's window markup is in its own folder, src/modules/<name>/markup.mjs
import { synthSection } from "../modules/resynth/markup.mjs";
import { windSection } from "../modules/wind-generator/markup.mjs";
import { roomverbSection } from "../modules/roomverb/markup.mjs";
import { seqPanel } from "../modules/sequencer/markup.mjs";
import { avcPanel } from "../modules/av-color/markup.mjs";
import { tapePanel } from "../modules/multitrack/markup.mjs";
import audioIn from "../modules/audio-in/markup.mjs";
import lfo from "../modules/lfo/markup.mjs";
import envelope from "../modules/envelope/markup.mjs";
import scope from "../modules/scope/markup.mjs";
import master from "../modules/master/markup.mjs";
import delay from "../modules/delay/markup.mjs";
import filter from "../modules/filter/markup.mjs";
import tapeLoop from "../modules/tape-loop/markup.mjs";
import bounce from "../modules/bounce/markup.mjs";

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
// modules there can be more than one of: each has a template the page makes new windows from
const MODULES = {
  "Audio In": audioIn,
  LFO: lfo,
  Envelope: envelope,
  Scope: scope,
  Sequencer: { outs: ["midi"], body: (n) => seqPanel(n) },
  Resynth: { ins: ["midi"], outs: ["midi", "audio"], body: () => synthSection() },
  "Wind Generator": { outs: ["audio"], body: () => windSection() },
  Roomverb: { ins: ["audio"], outs: ["audio"], body: () => roomverbSection() },
  Master: master,
  Delay: delay,
  Filter: filter,
  "Tape Loop": tapeLoop,
  Bounce: bounce,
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
      <button class="rv__btn pb__perf mono" type="button" data-pb-perf aria-expanded="false" title="Performance and latency"><span data-pb-perf-dsp>DSP \u2013</span><span data-pb-perf-fps>\u2013 fps</span></button>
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
