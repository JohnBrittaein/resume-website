export default {
  title: "Wind Generator",
  subtitle: "MUS 4460 Unit 2 project",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  cover: "/images/music/wind-generator-ui.png",
  coverAlt: "The Wind Generator panel: Air, Openness, Pitch and Body, Turbulence, the fan and its level meters",
  date: "2026-11",
  labOrder: 3,
  order: 9,
  wind: true,
  summary: "A Reaktor instrument that shapes pink noise into wind, with controls named for how wind sounds.",
  description:
    "Noise has no pitch or waveform; all of its character comes from how it is filtered and moved. This Reaktor instrument turns pink noise into wind through a chain of filters: a high-pass at 80 Hz, a low-pass for **Body**, a resonant peak EQ that makes it whistle and howl, and a final low-pass at 3.5 kHz to soften the top.\n\n" +
    "The controls are named after what they sound like, not what they do technically: **Air** (how much air is moving), **Openness** (the size of the space it moves through, from an open field to a leaky window), **Pitch** (how dark or bright it is) and **Body** (how thick it feels). A **Turbulence** section drives them with slow random modulation, so the wind gusts and dies down without ever falling into a loop. An animated fan on the panel moves with it.\n\n" +
    "Four snapshots show the range of one signal path: *Windy Field*, *Poorly Sealed Window*, *Storms Coming* and *Hurricane*.\n\n" +
    "The panel above is a browser version built from the same signal path and controls, with the fan spinning at the speed of the wind. Press On, or pick a snapshot.",
  video: { youtube: "DGjFyzLWkZ4", aspect: "9/16", title: "Wind Generator demo" },
  audio: [{ src: "/audiofiles/Wind_Generator_Demo.mp3", title: "Wind Generator demo" }],
  role: "Sole designer: built the signal path, controls, modulation and panel.",
  tools: ["Native Instruments Reaktor"],
  skills: ["Subtractive synthesis", "Sound design", "Filter design", "Interface design"],
  documents: [{ label: "Full project report", file: "/documents/reports/MUS4460_Wind_Generator_Report.pdf" }],
};
