// MUS 4460 final project. Lives in Music (it needs the before/after audio players)
// and is cross-listed in Work → Audio Tech, like the Max sequencer.
const dir = "/audiofiles/additive-resynthesis";
const pair = (label, name, ext = "m4a") => ({ label, tracks: [`${dir}/${name}-original.${ext}`, `${dir}/${name}-resynth.m4a`] });

export default {
  title: "Additive Resynthesis Synth",
  subtitle: "MUS 4460 final project",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  order: 8,
  summary: "A Python analyzer measures a sample's partials, and a Reaktor synth rebuilds the sound from 64 sine waves. Play it, or turn your own sound into an instrument, right here.",
  synth: true,
  cover: "/images/music/resynth-piano_analysis.png",
  coverAlt: "Spectrum, partial amplitudes and partials-over-time plots for a piano note",
  description:
    "Every pitched sound can be described as a set of partials, each with its own frequency and loudness. This project measures those partials from real recordings and rebuilds the sounds in Reaktor with a 64-partial **Sine Bank**.\n\n" +
    "A Python analyzer detects the note's fundamental, runs an FFT over short overlapping slices, finds the peak near each harmonic, and writes four tables: average partial loudness, frequency ratios, and 800 × 64 frames of each over time (one row every 16 ms), so decay, vibrato and pitch drift come through. The Reaktor ensemble steps through the frames with two nested Iteration loops, ordered so the Sine Bank updates without clicking.\n\n" +
    "Each row above plays the original sample next to its resynthesis. The **cello** is the closest match. The **piano** only sounded right once the analyzer measured its *inharmonicity*: stiff strings make each partial a little sharp, about a semitone by the 13th. The **throat singing** keeps its whistling overtone melody over a drone, and the **Otamatone** is a steady, nasal tone whose 2nd partial is louder than its fundamental. The **frog** shows the limit: a croak is mostly noise, which sine waves can't make. Adding a sines-plus-noise layer would be the next step.\n\n" +
    "**The playable synth at the top** is a JavaScript port of the analyzer and of the real-time engine from the follow-up Additive-Instrument app. Uploaded or recorded sounds go through the same steps in your browser: FFT, pitch tracking (YIN in place of librosa's pYIN), the stretch fit, two passes of partial tracking, then a 10 ms frames table with automatic loop points for sounds that sustain. On the five original samples it matches the Python output to within a cent. The synth runs in an AudioWorklet: one 64-sine bank per voice, reading the frames as the note plays and ping-ponging inside the loop while the key is held.",
  comparisons: {
    columns: ["Sample", "Resynthesized"],
    rows: [
      pair("Cello", "cello", "mp3"),
      pair("Piano", "piano", "mp3"),
      pair("Throat singing", "throat-singing"),
      pair("Otamatone", "otamatone"),
      pair("Frog croak", "frog", "mp3"),
    ],
  },
  role: "Sole developer: wrote the analyzer and built the Reaktor ensemble.",
  tools: ["Native Instruments Reaktor", "Python (NumPy, SciPy, librosa)", "JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Additive synthesis", "Spectral analysis", "Digital signal processing", "Reaktor event programming"],
  documents: [{ label: "Full project report", file: "/documents/reports/MUS4460_Additive_Resynthesis_Report.pdf" }],
};
