import { html, md, isTodo } from "../../scripts/lib/html.mjs";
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
  return html`<li class="track" data-cat="${cat}">
    <span class="track__n mono">${String(n).padStart(2, "0")}</span>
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

// Playable additive synth (src/js/additive.js, public/synth/).
const PRESETS = [["piano", "Piano"], ["cello", "Cello"], ["armonica", "Armonica"], ["otamatone", "Otamatone"], ["throat-singing", "Throat"]];
// A rotary knob over a range input (the input stays for keyboard and screen readers).
const knob = (name, label, min, max, value) => html`<label class="knob" data-knob>
      <input class="knob__input" type="range" min="${min}" max="${max}" value="${value}" data-default="${value}" data-synth-param="${name}" aria-label="${label}">
      <svg class="knob__dial" viewBox="0 0 48 48" aria-hidden="true"><path class="knob__track" d=""/><path class="knob__arc" d=""/><line class="knob__tick" x1="24" y1="24" x2="24" y2="8"/></svg>
      <output class="knob__val"></output>
      <span class="knob__name">${label}</span>
    </label>`;
const group = (label, body) => html`<div class="synth__group"><span class="synth__glabel">${label}</span><div class="synth__knobs">${body}</div></div>`;
const synthSection = () => html`<section class="synth" data-synth="${url("/synth/")}" aria-labelledby="synth-title">
  <div class="synth__top">
    <h2 class="synth__name" id="synth-title">Resynth</h2>
    <div class="synth__presets" role="group" aria-label="Instrument">
      ${PRESETS.map(([id, name]) => html`<button class="filter" type="button" data-synth-preset="${id}" aria-pressed="false">${name}</button>`)}
      <span class="synth__saved" data-synth-saved></span>
      <button class="filter" type="button" data-synth-preset="yours" aria-pressed="false" hidden>Custom</button>
      <button class="filter" type="button" data-synth-preset="morph" aria-pressed="false">Morph</button>
      <label class="synth__add" title="Add samples">+<input type="file" multiple accept="audio/*,.wav,.mp3,.m4a,.aif,.aiff,.ogg,.flac,.additive" data-synth-file aria-label="Add samples"></label>
      <button class="synth__small synth__rec" type="button" data-synth-record title="Record a sample">Rec</button>
    </div>
    <div class="synth__io">
      <button class="synth__small" type="button" data-synth-midi title="Connect a MIDI keyboard">MIDI</button>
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
      <label><span>Input</span><select data-set="midiIn"></select></label>
      <label><span>Channel</span><select data-set="midiCh"></select></label>
      <label><span>Output</span><select data-set="midiOut"></select></label>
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
  <div class="synth__morph" data-synth-morph-panel hidden>
    <select data-synth-morph-a aria-label="Morph from"></select>
    <label class="synth__fader"><input type="range" min="0" max="100" value="50" data-default="50" data-synth-param="morph" aria-label="Morph"><output></output></label>
    <select data-synth-morph-b aria-label="Morph to"></select>
  </div>
  <div class="synth__build" data-synth-build hidden>
    <div class="synth__build-head">
      <button class="synth__small synth__fold" type="button" data-synth-fold aria-expanded="true" aria-label="Show or hide the samples"><span aria-hidden="true">\u25be</span> <span data-synth-count></span></button>
      <input class="synth__namein" type="text" maxlength="40" placeholder="Name" data-synth-name aria-label="Instrument name">
      <button class="synth__small" type="button" data-synth-save>Save</button>
      <button class="synth__small" type="button" data-synth-delete hidden>Delete</button>
      <button class="synth__small" type="button" data-synth-export>Export</button>
      <button class="synth__small" type="button" data-synth-undo disabled title="Undo (Cmd/Ctrl+Z)">Undo</button>
      <button class="synth__small" type="button" data-synth-new hidden title="Start a new instrument">New</button>
    </div>
    <ul class="synth__zones" data-synth-zones></ul>
    <div class="synth__trim" data-synth-trim hidden>
      <canvas class="synth__wave" data-synth-wave aria-label="Waveform: drag the yellow handles to set the start and end"></canvas>
      <div class="synth__trim-bar">
        <span class="mono" data-synth-trim-info></span>
        <span class="synth__trim-btns">
          <button class="synth__small" type="button" data-synth-trim-auto>Auto</button>
          <button class="synth__small" type="button" data-synth-trim-play>Play</button>
          <button class="synth__small" type="button" data-synth-trim-split hidden>Split</button>
          <button class="synth__small" type="button" data-synth-trim-apply>Apply</button>
          <button class="synth__small" type="button" data-synth-trim-cancel>Cancel</button>
        </span>
      </div>
    </div>
  </div>
  <div class="synth__display">
    <div class="synth__panel">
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
  <div class="synth__controls">
    ${group("Tone", [knob("limit", "Partials", 1, 128, 128), knob("bright", "Bright", -100, 100, 0), knob("stretch", "Stretch", 0, 100, 0), knob("formant", "Formant", 0, 100, 100)])}
    ${group("Env", [knob("attack", "Attack", 0, 100, 0), knob("release", "Release", 0, 100, 35)])}
    ${group("Motion", [knob("speed", "Speed", -100, 100, 0), knob("glide", "Glide", 0, 100, 0), html`<span class="synth__toggles"><button class="synth__toggle" type="button" data-synth-freeze aria-pressed="false">Freeze</button><button class="synth__toggle" type="button" data-synth-loop aria-pressed="mixed" title="Loop while held: each sample's own setting, all on, or all off">Loop auto</button></span>`])}
    ${group("Mix", [knob("noise", "Noise", 0, 200, 100), knob("width", "Width", 0, 200, 100), knob("room", "Room", 0, 100, 0), knob("volume", "Vol", 0, 100, 80)])}
    <div class="synth__group synth__group--oct"><span class="synth__glabel">Oct</span><div class="synth__oct"><button class="synth__small" type="button" data-synth-oct="1" aria-label="Octave up">+</button><output class="synth__num" data-synth-oct-out>C4</output><button class="synth__small" type="button" data-synth-oct="-1" aria-label="Octave down">\u2212</button></div></div>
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
  <div class="item__grid">
    <div class="item__main">
      ${item.audio.map((a) => audioPlayer(a, { size: "player--big" }))}
      ${item.comparisons ? comparisonTable(item.comparisons) : ""}
      ${item.videos.map((v) => html`<div class="item__stage${v.aspect === "9/16" ? " item__stage--tall" : ""}">${videoEmbed(v)}</div>`)}
      ${item.embeds.map(embed)}
      ${item.cover && !item.video ? html`<figure class="item__figure item__figure--cover">${zoomable(item.cover, { group: item.slug, sizes: "(max-width: 900px) 100vw, 60vw" })}</figure>` : ""}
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
