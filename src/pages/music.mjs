import { html, md, isTodo } from "../../scripts/lib/html.mjs";
import { patchLab } from "./lab.mjs";
import { url } from "../../scripts/lib/paths.mjs";
import { audioPlayer, comparisonTable, videoEmbed, embed, picture, zoomable } from "../components/media.mjs";
import { pageHead, breadcrumbs, specList, linkList, credits, prevNext, arrow } from "../components/ui.mjs";

// Items that live in Music, plus Work items cross-listed with alsoIn: ["music"].
export function musicItems(items) {
  return items
    .filter((i) => i.section === "music" || i.alsoIn.includes("music"))
    .map((i) => (i.section === "music" ? i : { ...i, musicCategory: i.musicCategory || "instruments" }));
}

function track(item, n, site) {
  const cat = item.musicCategory || item.category;
  if (item.placeholder) {
    return html`<li class="track track--todo" data-cat="${cat}">
      <span class="track__n mono">${String(n).padStart(2, "0")}</span>
      <span class="track__main"><span class="track__title">${item.title}</span> <span class="todo-tag mono">[ADD PROJECT DETAILS]</span></span>
    </li>`;
  }
  const a = item.audio[0];
  // instruments show a picture of their interface
  const thumb = cat === "instruments"
    ? html`<a class="track__thumb" href="${url(item.url)}" tabindex="-1" aria-hidden="true">${item.cover ? picture(item.cover, { sizes: "160px", alt: "" }) : html`<span class="track__glyph">\u266a</span>`}</a>`
    : "";
  return html`<li class="track${thumb ? " track--thumb" : ""}" data-cat="${cat}">
    <span class="track__n mono">${String(n).padStart(2, "0")}</span>
    ${thumb}
    <span class="track__main">
      <a class="track__title" href="${url(item.url)}">${item.title}</a>
      ${item.summary ? html`<span class="track__sub">${item.summary}</span>` : ""}
    </span>
    <span class="track__play">
      ${a
        ? audioPlayer(a)
        : item.comparisons
          ? html`<a class="more mono" href="${url(item.url)}">Hear the comparisons ${arrow}</a>`
          : item.video
          ? html`<a class="more mono" href="${url(item.url)}">Watch the demo ${arrow}</a>`
          : html`<a class="more mono" href="${url(item.url)}">Details ${arrow}</a>`}
    </span>
  </li>`;
}

// A release card: cover art, title, date, compact Spotify player, streaming link.
function release(item) {
  const sp = item.embeds.find((e) => /spotify/i.test(e.provider || e.src));
  const all = item.links.find((l) => /all platforms/i.test(l.label));
  return html`<li class="release">
    <a class="release__cover" href="${url(item.url)}">${item.cover ? picture(item.cover, { sizes: "(max-width: 640px) 100vw, 25vw", alt: item.cover.alt }) : ""}</a>
    <a class="release__title" href="${url(item.url)}">${item.title}</a>
    <span class="release__meta mono">${[item.subtitle, item.dateText].filter(Boolean).join(" · ")}</span>
    ${sp ? embed({ ...sp, height: 80 }) : ""}
    ${all ? html`<a class="more mono" href="${all.url}" target="_blank" rel="noopener noreferrer">Listen everywhere ↗</a>` : ""}
  </li>`;
}

export function musicIndex(ctx) {
  const { site, items } = ctx;
  const all = musicItems(items);
  const groups = site.categories.music
    .map((c) => ({ ...c, list: all.filter((i) => (i.musicCategory || i.category) === c.slug) }))
    .filter((g) => g.list.length);
  const artist = site.socials.find((s) => s.label === "Spotify" && s.url);
  let n = 0;

  const body = html`
${pageHead({
  title: "Music",
})}
${ctx.musicBanner ? html`<figure class="music-banner">${picture(ctx.musicBanner, { sizes: "100vw", alt: "" })}</figure>` : ""}
<div class="wrap music">
  ${site.showPlaceholders && !site.socials.find((s) => /bandcamp|soundcloud|spotify/i.test(s.label) && s.url)
    ? html`<p class="todo-line mono">[ADD BANDCAMP / SOUNDCLOUD / SPOTIFY LINKS OR EMBEDS]</p>`
    : ""}
  ${groups.map(
    (g) => html`<section class="music__group" aria-labelledby="m-${g.slug}">
      <h2 class="music__h" id="m-${g.slug}"><span class="mono">${g.label}</span>${g.slug === "releases" && artist ? html` <a class="more mono music__artist" href="${artist.url}" target="_blank" rel="noopener noreferrer">Spotify artist page ↗</a>` : ""}</h2>
      ${g.slug === "releases" ? html`<ul class="releases">${g.list.map(release)}</ul>` : html`<ol class="tracks">${g.list.map((i) => track(i, ++n, site))}</ol>`}
    </section>`
  )}
</div>`;

  return {
    path: "/music/",
    section: "music",
    theme: "music",
    title: "Music",
    description: `Composition, sound design, instruments, and audio experiments by ${site.name}.`,
    body,
  };
}

// Browser version of the Wind Generator (src/js/wind.js, public/wind/), laid out like the Reaktor panel.
const wknob = (name, label, value, red = false) => html`<label class="wind__knob" data-ac-knob>
      <span class="wind__label${red ? " is-red" : ""}">${label}</span>
      <input class="wind__input" type="range" min="0" max="100" value="${value}" data-default="${value}" data-wind-param="${name}" aria-label="${label}">
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle class="wind__rim" cx="24" cy="24" r="21"/><circle class="wind__cap" cx="24" cy="24" r="16"/><line class="wind__ptr" x1="24" y1="8.5" x2="24" y2="17" data-ac-pointer/><circle class="wind__dot" cx="9" cy="39" r="1.4"/><circle class="wind__dot" cx="39" cy="39" r="1.4"/></svg>
    </label>`;
const meterSegs = () => html`${Array.from({ length: 18 }, () => html`<i></i>`)}`;
const windSection = () => html`<section class="wind" data-wind="${url("/wind/")}" aria-labelledby="wind-title">
  <div class="wind__grid">
    <div class="wind__head"><h2 class="wind__title" id="wind-title">&lt;Wind Generator&gt;</h2><p class="wind__stamp">Classified</p></div>
    <div class="wind__row wind__row--main">${wknob("air", "Air", 50)}${wknob("open", "Openness", 50)}${wknob("pitch", "Pitch", 50, true)}${wknob("body", "Body", 50)}</div>
    <div class="wind__turb">
      <span class="wind__turb-title">Turbulence</span>
      <div class="wind__turb-row">${wknob("speed", "Speed", 35)}<span class="wind__led" data-wind-led></span>${wknob("intensity", "Intensity", 45)}</div>
    </div>
    <div class="wind__screen">
      <div class="wind__meter" data-wind-meter>${meterSegs()}</div>
      <canvas class="wind__fan" data-wind-fan aria-label="Fan, spinning with the wind"></canvas>
      <div class="wind__meter" data-wind-meter>${meterSegs()}</div>
    </div>
    <div class="wind__row wind__row--io">${wknob("input", "Input", 80)}${wknob("width", "S Width", 70)}${wknob("output", "Output", 70)}</div>
    <div class="wind__foot">
      <span class="wind__on-wrap"><span class="wind__label">On</span><button class="wind__on" type="button" data-wind-on aria-pressed="false" aria-label="On"></button></span>
      <span class="wind__gov">Property of US Government</span>
      <select class="wind__snap" data-wind-snapshot aria-label="Preset"><option value="">Default</option>${["Windy Field", "Poorly Sealed Window", "Storms Coming", "Hurricane"].map((s) => html`<option>${s}</option>`)}</select>
      <button class="wind__color" type="button" data-wind-color data-color="pink" title="Pink noise" aria-label="Noise: pink"></button>
    </div>
  </div>
</section>`;

// Roomverb (src/js/roomverb.js): draw a room, hear it.
const rvknob = (name, label, value, out) => html`<label class="rv__knob" data-rv-knob="${name}" data-ac-knob>
      <input class="wind__input" type="range" min="0" max="100" value="${value}" data-default="${value}" aria-label="${label}">
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle class="rv__rim" cx="24" cy="24" r="19"/><line class="rv__ptr" x1="24" y1="9" x2="24" y2="18" data-ac-pointer/></svg>
      <output class="rv__val" data-rv-${out}></output><span class="rv__lbl">${label}</span>
    </label>`;
const roomverbSection = () => html`<section class="rv" data-roomverb="${url("/roomverb/")}" data-rv-audio="${url("/audiofiles/additive-resynthesis/")}" aria-labelledby="rv-title">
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

// Playable additive synth (src/js/additive.js, public/synth/).
const CHORDS = [["Major"], ["Minor"], ["Fifth"], ["Sus4"], ["Maj7"], ["Min7"], ["Pentatonic"], ["Whole tone"], ["Octave"]];
const PRESETS = [["piano", "Piano"], ["cello", "Cello"], ["armonica", "Armonica"], ["otamatone", "Otamatone"], ["throat-singing", "Throat"]];
// A rotary knob over a range input (the input stays for keyboard and screen readers).
const knob = (name, label, min, max, value) => html`<label class="knob" data-knob>
      <input class="knob__input" type="range" min="${min}" max="${max}" value="${value}" data-default="${value}" data-synth-param="${name}" aria-label="${label}">
      <svg class="knob__dial" viewBox="0 0 48 48" aria-hidden="true"><path class="knob__track" d=""/><path class="knob__arc" d=""/><line class="knob__tick" x1="24" y1="24" x2="24" y2="8"/></svg>
      <output class="knob__val"></output>
      <span class="knob__name">${label}</span>
    </label>`;
const group = (label, body) => html`<div class="synth__group" style="--n: ${body.length}"><span class="synth__glabel">${label}</span><div class="synth__knobs">${body}</div></div>`;
const ICONS = {
  undo: html`<path d="M4 7h6.5a3.5 3.5 0 0 1 0 7H8"/><path d="M6.5 4.5 4 7l2.5 2.5"/>`,
  export: html`<path d="M8 2.5v8M5 7.5l3 3 3-3M3.5 13.5h9"/>`,
  trash: html`<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>`,
  play: html`<path d="M5 3.5v9l7-4.5z" fill="currentColor"/>`,
  check: html`<path d="m3.5 8.5 3 3 6-7"/>`,
  close: html`<path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/>`,
  plus: html`<path d="M8 3.5v9M3.5 8h9"/>`,
  brush: html`<path d="M13.5 2.5 7 9"/><path d="M7 9c-1.5-.3-3 .7-3.2 2.3-.2 1.3-.8 2-1.8 2.2 2.8 1 5.6.2 6-2.6z"/>`,
  wrench: html`<path d="M10.2 2.6a3.2 3.2 0 0 0-3.9 4.1L2.6 10.4a1.3 1.3 0 0 0 1.8 1.8l3.7-3.7a3.2 3.2 0 0 0 4.1-3.9l-1.9 1.9-1.6-.4-.4-1.6z"/>`,
};
const icon = (name) => html`<svg class="synth__icon" viewBox="0 0 16 16" aria-hidden="true">${ICONS[name]}</svg>`;
const iconBtn = (attr, name, label) => html`<button class="synth__small synth__iconbtn" type="button" ${attr} aria-label="${label}" title="${label}">${icon(name)}</button>`;

const synthSection = () => html`<section class="synth" data-synth="${url("/synth/")}" aria-labelledby="synth-title">
  <div class="synth__top">
    <h2 class="synth__name" id="synth-title">Resynth</h2>
    <div class="synth__presets" role="group" aria-label="Instrument">
      ${PRESETS.map(([id, name]) => html`<button class="filter" type="button" data-synth-preset="${id}" aria-pressed="false">${name}</button>`)}
      <span class="synth__saved" data-synth-saved></span>
      <button class="filter" type="button" data-synth-preset="yours" aria-pressed="false" hidden>Custom</button>
    </div>
    <span class="synth__tools">
      <label class="synth__add" title="Add samples">${icon("plus")}<input type="file" multiple accept="audio/*,.wav,.mp3,.m4a,.aif,.aiff,.ogg,.flac,.additive" data-synth-file aria-label="Add samples"></label>
      <button class="synth__small synth__iconbtn synth__edit" type="button" data-synth-edit aria-pressed="false" aria-label="Edit samples" title="Edit samples" hidden>${icon("wrench")}</button>
      <button class="synth__small synth__iconbtn" type="button" data-synth-paint aria-label="Paint a sound" title="Paint a sound">${icon("brush")}</button>
    </span>
    <div class="synth__vol" title="Volume (the track shows the output level)">
      <span class="synth__vol-label">Vol</span>
      <span class="synth__vol-track"><canvas data-synth-volmeter aria-hidden="true"></canvas><input type="range" min="0" max="100" value="80" data-default="80" data-synth-param="volume" aria-label="Volume"></span>
      <output class="synth__vol-val"></output>
      <button class="synth__clip" type="button" data-synth-clip aria-label="Clip light: lights when the output is being limited, click to reset" title="Lights amber when the limiter is working, red when it is turning the sound down hard. Click to reset."></button>
    </div>
    <div class="synth__io">
      <select class="synth__patch" data-synth-patch aria-label="Patch" title="Knob settings: built-in starting points and your own"></select>
      <button class="synth__small synth__rec synth__recbtn" type="button" data-synth-record aria-label="Record a sample" title="Record a sample"></button>
      <button class="synth__small synth__rec" type="button" data-synth-take title="Record what you play">Bounce</button>
      <a class="synth__small synth__download" data-synth-download download="resynth.wav" hidden>WAV</a>
      <button class="synth__small" type="button" data-synth-settings aria-expanded="false" aria-label="Settings" title="Settings">⚙</button>
    </div>
  </div>
  <div class="synth__settings" data-synth-settings-panel hidden>
    <fieldset class="synth__set">
      <legend class="synth__glabel">Audio</legend>
      <label><span>Output</span><select data-set="out"></select></label>
      <label><span>Input</span><select data-set="in"></select></label>
      <button class="synth__small" type="button" data-set-names>Device names</button>
    </fieldset>
    <fieldset class="synth__set">
      <legend class="synth__glabel">MIDI</legend>
      <button class="synth__small" type="button" data-set-midi>Connect</button>
      <label><span>Input</span><select data-set="midiIn"></select></label>
      <label><span>Channel</span><select data-set="midiCh"></select></label>
      <label><span>Output</span><select data-set="midiOut"></select></label>
      <label class="synth__chk" title="MIDI Polyphonic Expression: per-note bend, pressure and slide"><input type="checkbox" data-set="mpe"> MPE</label>
      <p class="synth__hint">Right-click a knob to link it to a MIDI control or a modulator.</p>
      <button class="synth__small" type="button" data-set-cc-clear>Clear links</button>
    </fieldset>
    <fieldset class="synth__set">
      <legend class="synth__glabel">Display</legend>
      <label class="synth__chk"><input type="checkbox" data-set="keys"> Keyboard</label>
      <label class="synth__chk"><input type="checkbox" data-set="screens"> Screens</label>
      <label class="synth__chk"><input type="checkbox" data-set="labels"> Key letters</label>
      <label class="synth__chk"><input type="checkbox" data-set="qwerty"> Computer keys</label>
      <label class="synth__chk"><input type="checkbox" data-set="zones"> Sample colors</label>
      <label class="synth__chk"><input type="checkbox" data-set="meter"> Level meter</label>
    </fieldset>
  </div>
  <div class="synth__progress" data-synth-progress hidden><i></i></div>
  <div class="synth__stage">
  <div class="synth__build" data-synth-build hidden>
    <div class="synth__build-head">
      <button class="synth__small synth__fold" type="button" data-synth-fold aria-expanded="true" aria-label="Show or hide the samples"><span aria-hidden="true">\u25be</span> <span data-synth-count></span></button>
      <input class="synth__namein" type="text" maxlength="40" placeholder="Name" data-synth-name aria-label="Instrument name">
      <button class="synth__small" type="button" data-synth-save>Save</button>
      <button class="synth__small synth__iconbtn" type="button" data-synth-delete hidden aria-label="Delete" title="Delete">${icon("trash")}</button>
      ${iconBtn("data-synth-export", "export", "Export")}
      <button class="synth__small synth__iconbtn" type="button" data-synth-undo disabled aria-label="Undo" title="Undo (Cmd/Ctrl+Z)">${icon("undo")}</button>
      <button class="synth__small" type="button" data-synth-new hidden title="Start a new instrument">New</button>
      <span class="synth__grow"></span>
      <button class="synth__small" type="button" data-synth-clear title="Remove all samples and start over">Clear</button>
      ${iconBtn("data-synth-build-close", "close", "Close the sample list")}
    </div>
    <ul class="synth__zones" data-synth-zones></ul>
    <div class="synth__trim" data-synth-trim hidden>
      <canvas class="synth__wave" data-synth-wave aria-label="Waveform: drag the yellow handles to set the start and end"></canvas>
      <div class="synth__trim-bar">
        <span class="mono" data-synth-trim-info></span>
        <span class="synth__trim-btns">
          <button class="synth__small" type="button" data-synth-trim-auto>Auto</button>
          ${iconBtn("data-synth-trim-play", "play", "Play")}
          <button class="synth__small" type="button" data-synth-trim-split hidden>Split</button>
          ${iconBtn("data-synth-trim-apply", "check", "Apply")}
          ${iconBtn("data-synth-trim-cancel", "close", "Cancel")}
        </span>
      </div>
    </div>
  </div>
  <div class="synth__display">
    <div class="synth__panel">
      <div class="synth__view" role="group" aria-label="Partial levels">
        <button class="synth__small" type="button" data-synth-draw aria-pressed="false" title="Draw partial levels with the mouse">Draw</button>
        <button class="synth__small" type="button" data-synth-flat hidden title="Reset the drawn levels">Flat</button>
      </div>
      <canvas class="synth__bars" data-synth-bars aria-hidden="true"></canvas>
    </div>
    <div class="synth__panel">
      <div class="synth__view" role="group" aria-label="View">
        <button class="synth__small" type="button" data-synth-view="partials" aria-pressed="true">Partials</button>
        <button class="synth__small" type="button" data-synth-view="spectrogram" aria-pressed="false">Spectrum</button>
        <button class="synth__small" type="button" data-synth-view="scope" aria-pressed="false">Scope</button>
      </div>
      <canvas class="synth__map" data-synth-map aria-hidden="true"></canvas>
    </div>
  </div>
  </div>
  <div class="synth__morph is-off" data-synth-morph-panel>
    <span class="synth__modes"><button class="synth__morph-on" type="button" data-synth-mode="morph" aria-pressed="false" title="Blend the instrument above into another one">Morph</button><button class="synth__morph-on" type="button" data-synth-mode="talk" aria-pressed="false" title="Give the instrument above the voice of another sound: its formants, moving over time">Talk</button></span>
    <canvas class="synth__morphpad" data-synth-morph-pad aria-hidden="true"></canvas>
    <select class="synth__morph-b" data-synth-morph-b aria-label="Morph into"></select>
    <label class="visually-hidden">Morph amount<input type="range" min="0" max="100" value="50" data-default="50" data-synth-param="morph" aria-label="Morph amount"><output></output></label>
    <label class="visually-hidden">Talk amount<input type="range" min="0" max="100" value="100" data-default="100" data-synth-param="talk" aria-label="Talk amount"><output></output></label>
  </div>
  <div class="synth__paint" data-synth-paint-panel hidden>
    <canvas class="synth__paintcv" data-synth-paint-canvas aria-label="Paint partials over time: drag to paint, right-drag or Alt-drag to erase"></canvas>
    <div class="synth__trim-bar">
      <span class="mono">Partials over time · low at the bottom · right-drag erases</span>
      <span class="synth__trim-btns">
        <button class="synth__small" type="button" data-paint-fill="saw" title="Every harmonic, falling off">Saw</button>
        <button class="synth__small" type="button" data-paint-fill="odd" title="Odd harmonics only">Odd</button>
        <button class="synth__small" type="button" data-paint-fill="clear">Clear</button>
        <select class="synth__chord" data-paint-len aria-label="Length"><option value="1">1 s</option><option value="2" selected>2 s</option><option value="4">4 s</option></select>
        <button class="synth__small" type="button" data-paint-make title="Add it to Custom as a sample on C4">Make</button>
        ${iconBtn("data-paint-close", "close", "Close")}
      </span>
    </div>
  </div>
  <div class="synth__controls">
    <div class="synth__row">
    ${group("Tone", [knob("limit", "Partials", 1, 128, 128), knob("bright", "Bright", -100, 100, 0), knob("stretch", "Stretch", 0, 100, 0), knob("formant", "Formant", 0, 100, 100), knob("vowel", "Vowel", -100, 100, 0)])}
    ${group("Shape", [knob("oddeven", "Odd/Even", -100, 100, 0), knob("damp", "Damping", -100, 100, 0), knob("ens", "Spread", 0, 100, 0), knob("shift", "Shift", -100, 100, 0)])}
    ${group("Tune", [knob("harm", "Harmonize", 0, 100, 0), html`<select class="synth__chord" data-synth-chord aria-label="Chord" title="Chord the partials are pulled toward">${CHORDS.map(([n]) => html`<option>${n}</option>`)}</select>`])}
    ${group("Filter", [knob("cutoff", "Cutoff", 0, 100, 100), knob("res", "Res", 0, 100, 0)])}
    </div>
    <div class="synth__row">
    ${group("Env", [knob("attack", "Attack", 0, 100, 0), knob("release", "Release", 0, 100, 35)])}
    ${group("Playback", [knob("speed", "Speed", -100, 100, 0), knob("glide", "Glide", 0, 100, 0), knob("scan", "Scan", 0, 100, 0), knob("vibrato", "Vibrato", 0, 100, 0), html`<span class="synth__toggles"><button class="synth__toggle" type="button" data-synth-oneshot aria-pressed="false" title="Each note plays its whole sample, even after the key is let go">One-shot</button><button class="synth__toggle" type="button" data-synth-loop aria-pressed="mixed" title="Loop while held: each sample's own setting, all on, or all off">Loop auto</button></span>`])}
    ${group("Mod", [knob("lforate", "LFO rate", 0, 100, 40), knob("lfoamt", "LFO amt", 0, 100, 50), knob("envtime", "Env time", 0, 100, 40), knob("envamt", "Env amt", -100, 100, 50), html`<select class="synth__chord" data-synth-lfoshape aria-label="LFO shape"><option value="sine">Sine</option><option value="tri">Triangle</option><option value="saw">Saw</option><option value="square">Square</option><option value="random">Random</option></select>`])}
    ${group("Mix", [knob("noise", "Noise", 0, 200, 100), knob("width", "Width", 0, 200, 100), knob("room", "Room", 0, 100, 0)])}
    <div class="synth__group synth__group--oct"><span class="synth__glabel">Oct</span><div class="synth__oct"><button class="synth__small" type="button" data-synth-oct="1" aria-label="Octave up">+</button><output class="synth__num" data-synth-oct-out>C4</output><button class="synth__small" type="button" data-synth-oct="-1" aria-label="Octave down">\u2212</button></div></div>
    </div>
  </div>
  <canvas class="synth__meter" data-synth-meter aria-hidden="true"></canvas>
  <div class="synth__keys" data-synth-keys></div>
  <p class="synth__status mono" data-synth-status aria-live="polite"></p>
  <noscript><p>The synth needs JavaScript.</p></noscript>
</section>`;

export function musicItem(ctx, item) {
  const { site, items } = ctx;
  const all = musicItems(items).filter((i) => i.section === "music");
  const body = html`
<article class="item wrap">
  ${breadcrumbs([{ label: "Music", href: "/music/" }, ...(item.categoryLabel ? [{ label: item.categoryLabel, href: "/music/" }] : []), { label: item.title }])}
  <h1 class="page-title page-title--item">${item.title}</h1>
  ${item.subtitle ? html`<p class="item__sub mono">${item.subtitle}</p>` : ""}
  ${item.lede ? html`<p class="lede">${item.lede}</p>` : ""}
  ${item.synth ? synthSection() : ""}
  ${item.wind ? windSection() : ""}
  ${item.roomverb ? roomverbSection() : ""}
  ${item.patch ? html`<div class="item__patch item__patch--solo">${patchLab({ ...item.patch, solo: true })}</div>` : ""}
  <div class="item__grid">
    <div class="item__main">
      ${item.audio.map((a) => audioPlayer(a, { size: "player--big" }))}
      ${item.comparisons ? comparisonTable(item.comparisons) : ""}
      ${item.videos.map((v) => html`<div class="item__stage${v.aspect === "9/16" ? " item__stage--tall" : ""}">${videoEmbed(v)}</div>`)}
      ${item.embeds.map(embed)}
      ${item.cover && !item.video && !item.patch ? html`<figure class="item__figure item__figure--cover">${zoomable(item.cover, { group: item.slug, sizes: "(max-width: 900px) 100vw, 60vw" })}</figure>` : ""}
      <div class="prose">${md(item.description, { placeholders: site.showPlaceholders })}</div>
    </div>
    <aside class="item__aside">
      ${specList([
        ["Category", item.categoryLabel],
        ["Year", item.year],
        ["Role", item.role],
        ["Tools", item.tools],
        ["Skills", item.skills],
      ])}
      ${credits(item)}
      ${linkList(item)}
    </aside>
  </div>
</article>
${prevNext(all, item)}`;

  return {
    path: item.url,
    section: "music",
    theme: "music",
    title: item.title,
    description: item.summary || `${item.title}, ${item.categoryLabel.toLowerCase()} by ${site.name}.`,
    og: item.og,
    ogType: item.audio.length ? "music.song" : "article",
    body,
  };
}

export { isTodo, picture };

// The patch bay (src/pages/lab.mjs) puts these panels on one page.
export { synthSection, windSection, roomverbSection };
