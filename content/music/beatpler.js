// Patchy Lab's sampler and drum machine, with its own page.
export default {
  title: "Beatpler",
  subtitle: "Sampler and drum machine",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 3.5,
  order: 14,
  labKind: "Instrument",
  cover: "/images/music/beatpler.png",
  coverAlt: "Beatpler: an amber screen with a kick drum's waveform, sixteen pads, a step sequencer and four effects",
  summary: "A sampler and drum machine with sixteen pads, a step sequencer and four effects, in the style of the hardware samplers of the 2000s.",
  patch: { key: "beatpler" },
  description:
    "Play the pads with a mouse, the computer keyboard or a MIDI controller, or draw a beat into the steps. There are four kits (Deep, Club, Dust and Toy). Sample records an input, Skip Back keeps what was just played, and Load takes files. A sample can be trimmed, pitched, reversed, looped, matched to the tempo, or chopped across the pads.\n\n" +
    "Patterns are recorded live or in steps, with swing, note repeat and a velocity lane, and can be chained into a song. Four effects run at once, two for chosen pads and two for everything.\n\n" +
    "The kits are calculated rather than recorded. The sound is written in C++ and compiled to WebAssembly for the browser. Beatpler is also a module in [Patchy Lab](/lab/patch-bay/).",
  role: "Sole developer.",
  tools: ["C++", "WebAssembly", "JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Sampling", "Drum synthesis", "Digital signal processing", "Interface design"],
};
