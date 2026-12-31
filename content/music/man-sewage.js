// Patchy Lab's overdrive with a chorus, with its own page: the effect with an audio input.
export default {
  title: "Man-Sewage",
  subtitle: "Overdrive and chorus",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 5.3,
  order: 17,
  labKind: "Effect",
  cover: "/images/music/man-sewage.webp",
  coverAlt: "Man-Sewage: a small dark box on a wooden desk, with green Drive, Tone and Level knobs, chorus buttons and an arrow from Drive to Chorus",
  summary: "An overdrive and a chorus in one box, in either order.",
  patch: { key: "man-sewage" },
  description:
    "Choose an input (a microphone, guitar or interface) to play through it. Drive, Tone and Level are the overdrive. The chorus is the one from [Djoonos 69](/music/djoonos-69/): I, II, or both. The button at the bottom swaps the two: chorus after the drive is wide and clear, chorus before it is thicker and rougher.\n\n" +
    "The sound is written in C++ and compiled to WebAssembly for the browser. Man-Sewage is also a module in [Patchy Lab](/lab/patch-bay/).",
  role: "Sole developer.",
  tools: ["C++", "WebAssembly", "JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Distortion effects", "Chorus effects", "Digital signal processing", "Interface design"],
};
