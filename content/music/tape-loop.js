// Patchy Lab's tape echo, with its own page: the patcher embedded with a sequencer and Resynth to feed it.
export default {
  title: "Tape Loop",
  subtitle: "Tape echo with movable heads",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 5,
  order: 12,
  labKind: "Effect",
  cover: "/images/music/tape-loop.png",
  coverAlt: "Tape Loop: a loop of tape round two reels, with the record head and four playback heads",
  summary: "An echo built as a loop of tape: drag four playback heads around the loop, wear the tape out, splice in a fresh one.",
  patch: {
    key: "tape-loop",
    windows: ["Sequencer", "Resynth", "Tape Loop"],
    def: { name: "Tape echoes", cables: [["Resynth", "Tape Loop"], ["Tape Loop", "Output"]], midi: [["Sequencer", "Resynth"]], knobs: { "Tape Loop": { "tl-mix": 45 } } },
  },
  description:
    "Tape Loop is a module in [Patchy Lab](/lab/patch-bay/), shown here patched to a sequencer and Resynth. The sound is printed onto a loop of tape as it passes the record head and travels round it. Each of the four playback heads is an echo; drag a head round the loop to change its timing, and switch heads on and off with 1 to 4.\n\n" +
    "Length is the tape speed, so turning it bends the pitch, as on a real machine. Feedback sends the heads back to the record head through the tape's losses (top end, low end and saturation). Age wears the tape: duller, more wow and flutter, short dropouts and hiss under the sound. The scissors splice in fresh tape, which then wears back to the Age setting. With Sync on, the loop length steps through note lengths at the patcher's tempo and the heads land on sixteenths.",
  role: "Sole developer.",
  tools: ["JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Delay effects", "Tape modelling", "Digital signal processing", "Interface design"],
};
