// Patchy Lab's tape recorder, with its own page: the patcher embedded with a sequencer and Resynth to record.
export default {
  title: "Multitrack",
  subtitle: "Four-track tape recorder for the browser",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 4,
  order: 11,
  labKind: "Recorder",
  cover: "/images/music/multitrack.png",
  coverAlt: "Multitrack: four tape tracks with faders and meters beside a cassette, VU meter and transport",
  summary: "A four-track tape recorder modelled on cassette portastudios: record, overdub and bounce tracks, with the sound of tape.",
  patch: {
    key: "multitrack",
    windows: ["Sequencer", "Resynth", "Multitrack"],
    def: { name: "Record the sequencer", cables: [["Resynth", "Multitrack"], ["Resynth", "Output"], ["Multitrack", "Output"]], midi: [["Sequencer", "Resynth"]] },
  },
  description:
    "Multitrack is a module in [Patchy Lab](/lab/patch-bay/), shown here patched to a sequencer and Resynth. Arm a track, press record and play; the transport, rewind, loop region and count-in work like a portastudio. Tracks can be overdubbed, bounced down to a free track, sent to effects, compressed and mixed on faders with stereo meters. Cassette is the same deck with one stereo track.\n\n" +
    "The tape is modelled rather than sampled. Recording goes through pre-emphasis, saturation at four times the sample rate and de-emphasis on playback, so loud highs compress first, as on real tape. The low end has a head bump, the top end follows the tape speed, and the speed drifts slightly (wow and flutter). Tape types and noise reduction change the saturation, hiss and top end. Each strip has a compressor that follows the average level with a soft knee and a release that slows the longer it works. Recording stays in time with the patcher's transport, and the input latency can be measured and taken out.",
  role: "Sole developer.",
  tools: ["JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Tape modelling", "Digital signal processing", "Dynamics processing", "Interface design"],
};
