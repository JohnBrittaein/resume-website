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
        <p class="lab-tile__sum">All of them on one page: patch Resynth and the Wind Generator through a delay, a filter and Roomverb, and record the result.</p>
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
const pbknob = (name, label, value) => html`<label class="rv__knob pb__knob" data-pb-knob="${name}" data-ac-knob>
      <input class="wind__input" type="range" min="0" max="100" value="${value}" data-default="${value}" aria-label="${label}">
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle class="rv__rim" cx="24" cy="24" r="19"/><line class="rv__ptr" x1="24" y1="9" x2="24" y2="18" data-ac-pointer/></svg>
      <output class="rv__val" data-pb-val="${name}"></output><span class="rv__lbl">${label}</span>
    </label>`;
const jackIn = (n) => html`<button class="pb__jack pb__jack--in" type="button" data-pb-in="${n}" aria-label="${n} input" title="${n} input"></button>`;
const jackOut = (n) => html`<button class="pb__jack pb__jack--out" type="button" data-pb-out="${n}" aria-label="${n} output" title="${n} output: drag to an input"></button>`;
const mod = (name, { input = false, output = false, body = "", panel = null } = {}) => html`<div class="pb__mod" data-pb-mod="${name}">
    ${input ? jackIn(name) : html`<span class="pb__nojack"></span>`}
    <div class="pb__mod-body">
      <span class="pb__mod-name">${name}<i class="pb__dot" data-pb-live="${name}" title="Running"></i></span>
      ${panel ? html`<a class="pb__goto mono" href="#${panel}">Controls below \u2193</a>` : ""}
      ${body}
    </div>
    ${output ? jackOut(name) : html`<span class="pb__nojack"></span>`}
  </div>`;

export function patchBayPage(ctx) {
  const { site } = ctx;
  const body = html`
${pageHead({ title: "Patch bay", lede: "Resynth, the Wind Generator and Roomverb on one page, with a delay, a filter and a recorder. Drag from an output to an input to connect them." })}
<div class="wrap-wide pb-page">
  <section class="pb" data-patchbay aria-label="Patch bay">
    <div class="pb__bar">
      <span class="pb__name">Patch bay</span>
      <select class="rv__select pb__patch" data-pb-patch aria-label="Patch"></select>
      <span class="pb__hint mono">Drag from an output (right side) to an input (left side). Click a cable to remove it.</span>
    </div>
    <div class="pb__rack" data-pb-rack>
      <svg class="pb__cables" data-pb-cables aria-hidden="true"></svg>
      <div class="pb__col">
        <span class="pb__col-h mono">Instruments</span>
        ${mod("Resynth", { output: true, panel: "pb-resynth" })}
        ${mod("Wind Generator", { output: true, panel: "pb-wind" })}
      </div>
      <div class="pb__col">
        <span class="pb__col-h mono">Effects</span>
        ${mod("Delay", { input: true, output: true, body: html`<div class="pb__knobs">${pbknob("delay-time", "Time", 45)}${pbknob("delay-fb", "Feedback", 40)}${pbknob("delay-mix", "Mix", 35)}</div>` })}
        ${mod("Filter", { input: true, output: true, body: html`<div class="pb__knobs"><select class="rv__select pb__ftype" data-pb-ftype aria-label="Filter type"><option value="lowpass">Low-pass</option><option value="highpass">High-pass</option><option value="bandpass">Band-pass</option></select>${pbknob("filter-cut", "Cutoff", 70)}${pbknob("filter-res", "Res", 15)}</div>` })}
        ${mod("Roomverb", { input: true, output: true, panel: "pb-roomverb" })}
      </div>
      <div class="pb__col">
        <span class="pb__col-h mono">Out</span>
        ${mod("Recorder", { input: true, body: html`<div class="pb__rec"><button class="rv__btn" type="button" data-pb-rec aria-pressed="false">Rec</button><span class="mono pb__rec-time" data-pb-rec-time></span><a class="rv__btn" data-pb-rec-dl hidden>Download</a></div>` })}
        ${mod("Output", { input: true, body: html`<div class="pb__knobs">${pbknob("out-vol", "Volume", 80)}<canvas class="pb__meter" data-pb-meter aria-hidden="true"></canvas></div>` })}
      </div>
    </div>
  </section>
  <details class="pb__panel" id="pb-resynth" open><summary class="mono">Resynth</summary>${synthSection()}</details>
  <details class="pb__panel" id="pb-wind" open><summary class="mono">Wind Generator</summary>${windSection()}</details>
  <details class="pb__panel" id="pb-roomverb" open><summary class="mono">Roomverb</summary>${roomverbSection()}</details>
</div>`;
  return { path: "/lab/patch-bay/", section: "lab", theme: "dark", title: "Patch bay", description: `Patch ${site.name}'s browser instruments and effects together.`, body };
}
