import { html } from "../../scripts/lib/html.mjs";
import { url } from "../../scripts/lib/paths.mjs";
import { picture } from "../components/media.mjs";
import { pageHead, arrow } from "../components/ui.mjs";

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
  <p class="mono" style="opacity: 0.6; font-size: 0.75rem">Wood backgrounds in Patchy Lab: <a href="https://www.magnific.com/">Designed by Magnific</a></p>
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
