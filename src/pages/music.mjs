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
const PRESETS = [["piano", "Piano"], ["cello", "Cello"], ["flute", "Flute"], ["armonica", "Armonica"], ["otamatone", "Otamatone"], ["otamatone-squeeze", "Otamatone squeeze"], ["throat-singing", "Throat singing"]];
const slider = (name, label, min, max, value) => html`<label class="synth__ctl"><span class="mono">${label}</span><input type="range" min="${min}" max="${max}" value="${value}" data-synth-param="${name}"><output></output></label>`;
const synthSection = () => html`<section class="synth" data-synth="${url("/synth/")}" aria-labelledby="synth-title">
  <div class="synth__head">
    <h2 class="section-title synth__title" id="synth-title">Additive Resynthesizer</h2>
  </div>
  <div class="synth__bar">
    <div class="synth__presets" role="group" aria-label="Instrument">
      ${PRESETS.map(([id, name]) => html`<button class="filter" type="button" data-synth-preset="${id}" aria-pressed="false">${name}</button>`)}
      <button class="filter" type="button" data-synth-preset="yours" aria-pressed="false" hidden>Your instrument</button>
      <button class="filter" type="button" data-synth-preset="morph" aria-pressed="false">Morph</button>
    </div>
    <div class="synth__actions">
      <label class="btn btn--solid synth__upload">Add samples<input type="file" multiple accept="audio/*,.wav,.mp3,.m4a,.aif,.aiff,.ogg,.flac,.additive" data-synth-file></label>
      <button class="btn" type="button" data-synth-record>Record sample</button>
      <button class="btn" type="button" data-synth-midi>Connect MIDI</button>
    </div>
  </div>
  <div class="synth__morph" data-synth-morph-panel hidden>
    <label class="synth__ctl synth__ctl--select"><span class="mono">A</span><select data-synth-morph-a></select></label>
    ${slider("morph", "Morph", 0, 100, 50)}
    <label class="synth__ctl synth__ctl--select"><span class="mono">B</span><select data-synth-morph-b></select></label>
  </div>
  <div class="synth__build" data-synth-build hidden>
    <div class="synth__build-head">
      <h3 class="synth__build-title mono">Samples</h3>
      <button class="synth__small" type="button" data-synth-export>Export</button>
    </div>
    <ul class="synth__zones" data-synth-zones></ul>
    <div class="synth__trim" data-synth-trim hidden>
      <p class="synth__trim-head"><span class="mono">Trim</span> <span data-synth-trim-name></span></p>
      <canvas class="synth__wave" data-synth-wave aria-label="Waveform: drag the yellow handles to set the start and end"></canvas>
      <div class="synth__trim-bar">
        <span class="mono" data-synth-trim-info></span>
        <span class="synth__trim-btns">
          <button class="synth__small" type="button" data-synth-trim-auto>Auto</button>
          <button class="synth__small" type="button" data-synth-trim-play>Play</button>
          <button class="synth__small" type="button" data-synth-trim-apply>Apply</button>
          <button class="synth__small" type="button" data-synth-trim-cancel>Cancel</button>
        </span>
      </div>
    </div>
  </div>
  <p class="synth__info mono" data-synth-info></p>
  <div class="synth__display">
    <div class="synth__panel">
      <canvas class="synth__bars" data-synth-bars aria-hidden="true"></canvas>
    </div>
    <div class="synth__panel">
      <div class="synth__view" role="group" aria-label="View">
        <button class="synth__small" type="button" data-synth-view="partials" aria-pressed="true">Partials</button>
        <button class="synth__small" type="button" data-synth-view="spectrogram" aria-pressed="false">Spectrogram</button>
      </div>
      <canvas class="synth__map" data-synth-map aria-hidden="true"></canvas>
    </div>
  </div>
  <div class="synth__controls">
    ${slider("limit", "Partials", 1, 128, 128)}
    ${slider("attack", "Attack", 0, 100, 0)}
    ${slider("release", "Release", 0, 100, 35)}
    ${slider("bright", "Brightness", -100, 100, 0)}
    ${slider("stretch", "Stretch", 0, 100, 0)}
    ${slider("speed", "Speed", -100, 100, 0)}
    ${slider("noise", "Noise", 0, 200, 100)}
    ${slider("formant", "Formant", 0, 100, 100)}
    ${slider("vibrato", "Vibrato", 0, 100, 0)}
    ${slider("glide", "Glide", 0, 100, 0)}
    ${slider("width", "Width", 0, 200, 100)}
    ${slider("room", "Room", 0, 100, 0)}
    <div class="synth__ctl synth__ctl--row">
      <label class="synth__check"><input type="checkbox" data-synth-freeze> <span class="mono">Freeze</span></label>
      <div class="synth__oct" role="group" aria-label="Octave"><span class="mono">Octave</span><button class="btn" type="button" data-synth-oct="-1" aria-label="Octave down">\u2212</button><output class="synth__num" data-synth-oct-out>C4</output><button class="btn" type="button" data-synth-oct="1" aria-label="Octave up">+</button></div>
    </div>
  </div>
  <div class="synth__keys" data-synth-keys></div>
  <div class="synth__output">
    <button class="btn" type="button" data-synth-take>Record output</button>
    <a class="synth__download" data-synth-download download="synth-take.wav" hidden>Download WAV</a>
    <p class="synth__status mono" data-synth-status aria-live="polite"></p>
  </div>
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
