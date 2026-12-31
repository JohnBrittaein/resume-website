// Patchy Lab's six-string synth, with its own page.
export default {
  title: "Polystrum 60",
  subtitle: "Six-string synth",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 3.6,
  order: 15,
  labKind: "Instrument",
  cover: "/images/music/polystrum-60.png",
  coverAlt: "Polystrum 60: six glowing strings with a bar of light on each fret, chord buttons, rows of knobs, a step sequencer and a keyboard",
  summary: "A synth with six voices, each one a string. Chords are strummed, picked, slid along the neck or played from the keys.",
  patch: { key: "polystrum-60" },
  description:
    "Pick a chord and strum it, or slide along the neck and the ribbon from one chord to the next. With Frets on, each string can be moved by itself, and the strip below the neck moves all of them. Chords can come from fifteen types, from a key in one of seven scales, or from sets of your own. It can be played with a mouse, the computer keyboard or a MIDI controller.\n\n" +
    "Each voice has saw, pulse, sub and noise, a four-pole filter and an envelope, with an LFO and a chorus for all of them. There is an arpeggiator, a melody voice over held chords, and a sequencer that records strums, slides and notes as they are played.\n\n" +
    "The sound is written in C++ and compiled to WebAssembly for the browser. Polystrum 60 is also a module in [Patchy Lab](/lab/patch-bay/).",
  role: "Sole developer.",
  tools: ["C++", "WebAssembly", "JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Synthesis", "Digital signal processing", "Interface design"],
};
