// Patchy Lab's bouncing-ball echo, with its own page: the patcher embedded with a sequencer and Resynth to feed it.
export default {
  title: "Bounce",
  subtitle: "Echoes that bounce like a ball",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 6,
  order: 13,
  labKind: "Effect",
  cover: "/images/music/bounce.png",
  coverAlt: "Bounce: coloured balls bouncing along a floor, with the dotted path of their echoes",
  summary: "Every sound drops a ball and every bounce is an echo, speeding up and fading the way a real ball does.",
  patch: {
    key: "bounce",
    windows: ["Sequencer", "Resynth", "Bounce"],
    def: { name: "Bouncing balls", cables: [["Resynth", "Bounce"], ["Bounce", "Output"]], midi: [["Sequencer", "Resynth"]], knobs: { Bounce: { "bn-mix": 45 } } },
  },
  description:
    "Bounce is a module in [Patchy Lab](/lab/patch-bay/), shown here patched to a sequencer and Resynth. A ball that loses part of its energy at each bounce lands after shorter and shorter gaps, so the echoes speed up as they fade, and later ones are duller. Drop sets the height (the time to the first bounce), Bounce how much energy the ball keeps, and Tilt rolls it across the stereo field. Rise plays the pattern backwards: quiet, quick taps building to the big one.\n\n" +
    "The echoes are taps on one delay line rather than feedback, so the pattern is exact. Each sound is detected as it arrives and drops its own ball on the display, which follows the same timing as the echoes. With Sync on, Drop steps through note lengths at the patcher's tempo.",
  role: "Sole developer.",
  tools: ["JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Delay effects", "Physical modelling", "Digital signal processing", "Interface design"],
};
