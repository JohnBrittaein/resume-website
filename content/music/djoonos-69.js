// Patchy Lab's chorus, with its own page: the effect with an audio input.
export default {
  title: "Djoonos 69",
  subtitle: "Chorus from an eighties synth",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 5.2,
  order: 16,
  labKind: "Effect",
  cover: "/images/music/djoonos-69.webp",
  coverAlt: "Djoonos 69: a small dark box on a wooden desk, with a red Chorus stripe and three buttons, Off, I and II",
  summary: "The stereo chorus of a Juno-60, matched to recordings of a real one: I, II, or both.",
  patch: { key: "djoonos-69" },
  description:
    "Choose an input (a microphone or interface) to play through it. I is slow and wide, II is faster, and I + II is a quick shimmer. The original's hiss is there too, as a setting.\n\n" +
    "The circuit follows Roland's service notes; the delay times, speeds and levels were measured from recordings of a Juno-60. The sound is written in C++ and compiled to WebAssembly for the browser. Djoonos 69 is also a module in [Patchy Lab](/lab/patch-bay/), and the chorus inside [Polystrum 60](/music/polystrum-60/).",
  role: "Sole developer.",
  tools: ["C++", "WebAssembly", "JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Chorus effects", "Analog modelling", "Digital signal processing", "Interface design"],
};
