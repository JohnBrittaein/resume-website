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
const PRESETS = [["piano", "Piano"], ["cello", "Cello"], ["flute", "Flute"], ["otamatone", "Otamatone"], ["throat-singing", "Throat singing"]];
const synthSection = () => html`<section class="synth" data-synth="${url("/synth/")}" aria-labelledby="synth-title">
  <div class="synth__head">
    <h2 class="section-title synth__title" id="synth-title">Play it</h2>
    <p class="synth__intro">Every sound below is 64 sine waves. Pick one of the analyzed instruments, or upload or record your own note and the analyzer turns it into an instrument right here in your browser. Nothing gets uploaded anywhere.</p>
  </div>
  <div class="synth__bar">
    <div class="synth__presets" role="group" aria-label="Instrument">
      ${PRESETS.map(([id, name]) => html`<button class="filter" type="button" data-synth-preset="${id}" aria-pressed="false">${name}</button>`)}
      <button class="filter synth__yours" type="button" data-synth-preset="yours" aria-pressed="false" hidden>Your sound</button>
    </div>
    <div class="synth__actions">
      <label class="btn btn--solid synth__upload">Upload a sample<input type="file" accept="audio/*,.wav,.mp3,.m4a,.aif,.aiff,.ogg,.flac" data-synth-file></label>
      <button class="btn" type="button" data-synth-record>Record</button>
    </div>
  </div>
  <p class="synth__info mono" data-synth-info></p>
  <div class="synth__display">
    <figure class="synth__panel">
      <canvas class="synth__bars" data-synth-bars aria-hidden="true"></canvas>
      <figcaption class="mono">Partials sounding now (1 → 64)</figcaption>
    </figure>
    <figure class="synth__panel">
      <canvas class="synth__map" data-synth-map aria-hidden="true"></canvas>
      <figcaption class="mono">Partials over time (low at the bottom, loop shaded)</figcaption>
    </figure>
  </div>
  <div class="synth__controls">
    <label class="synth__limit"><span class="mono">Partials</span><input type="range" min="1" max="64" value="64" data-synth-limit aria-describedby="synth-limit-help"><output class="synth__num" data-synth-limit-out>64</output></label>
    <div class="synth__oct" role="group" aria-label="Octave"><span class="mono">Octave</span><button class="btn" type="button" data-synth-oct="-1" aria-label="Octave down">\u2212</button><output class="synth__num" data-synth-oct-out>C4</output><button class="btn" type="button" data-synth-oct="1" aria-label="Octave up">+</button></div>
  </div>
  <p class="synth__help" id="synth-limit-help">Drag <strong>Partials</strong> down while you play to hear the sound with fewer sine waves, all the way down to a plain beep.</p>
  <div class="synth__keys" data-synth-keys></div>
  <p class="synth__status mono" data-synth-status aria-live="polite">Loading\u2026</p>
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
