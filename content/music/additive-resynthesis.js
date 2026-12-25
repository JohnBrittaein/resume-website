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
  summary: "A Python analyzer measures a sample's partials, and a Reaktor synth rebuilds the sound from 64 sine waves. Includes a browser version that can analyze your own samples.",
  synth: true,
  cover: "/images/music/resynth-piano_analysis.png",
  coverAlt: "Spectrum, partial amplitudes and partials-over-time plots for a piano note",
  description:
    "Every pitched sound can be described as a set of partials, each with its own frequency and loudness. This project measures those partials from real recordings and rebuilds the sounds in Reaktor with a 64-partial **Sine Bank**.\n\n" +
    "A Python analyzer detects the note's fundamental, runs an FFT over short overlapping slices, finds the peak near each harmonic, and writes four tables: average partial loudness, frequency ratios, and 800 × 64 frames of each over time (one row every 16 ms), so decay, vibrato and pitch drift come through. The Reaktor ensemble steps through the frames with two nested Iteration loops, ordered so the Sine Bank updates without clicking.\n\n" +
    "Each row above plays the original sample next to its resynthesis. The **cello** is the closest match. The **piano** only sounded right once the analyzer measured its *inharmonicity*: stiff strings make each partial a little sharp, about a semitone by the 13th. The **throat singing** keeps its whistling overtone melody over a drone, and the **Otamatone** is a steady, nasal tone whose 2nd partial is louder than its fundamental. The **frog** shows the limit: a croak is mostly noise, which sine waves can't make. Adding a sines-plus-noise layer would be the next step.\n\n" +
    "The synth above takes the project further in the browser, as a sines + noise + transients model. Its analyzer starts with the same steps as the Python one (FFT, pitch tracking with YIN, the stretch fit, harmonic tracking, a 10 ms frames table with loop points), uses up to 128 partials for low notes so harmonics reach 18 kHz, then measures each partial's phase so the sines can be rebuilt exactly (McAulay-Quatieri cubic phase interpolation) and subtracted from the recording. What is left, the residual, is stored as a noise floor in 64 bands plus the noise around each partial and how wide it spreads, and the start of the note is kept as a short attack clip. Steady peaks that aren't harmonics get their own partials, and sounds that don't fit the harmonic series at all, like bells, are tracked peak by peak. It also records how the partials line up with each other and how the residual pulses within each vibration. Playback runs in an AudioWorklet: a 64-sine bank per voice with the harmonics locked to the fundamental and started in their recorded alignment, so the waveform keeps its shape, FFT-shaped noise for the residual that pulses with the note and moves with its pitch, and the attack clip. Notes between two samples blend both, and with glide on, a new note slides the held one instead of re-attacking. Stereo recordings are analyzed as mid and side: each partial's place in the stereo image and the side channel's noise are measured, so the resynthesis keeps the recording's width, and Room adds a stereo reverb for mono sources. When a note is played away from its sample's pitch, Formant keeps each partial's loudness on the sample's spectral envelope instead of shifting the whole spectrum (for sounds with enough partials to have one; a glass or bell transposes as a whole). Held notes loop forward with a crossfade, releasing a sustained note crossfades into its recorded ending, and MIDI pitch bend and the mod wheel (vibrato) are supported. Played at their own pitch, the resynthesized samples come out 7% (piano) to 68% (frog) closer to the originals than with sines alone, by log-spectral distance. Several samples can be combined into one instrument, with each key using the nearest sample, as in instrument.py, and two instruments can be morphed by blending their partials and residuals frame by frame. The armonica preset is built from the wine glass recordings behind the [Armonica instrument](/music/armonica-instrument/) (9 notes, D5 to B5), and the otamatone presets from the Unit 1 Kontakt sample library (14 straight and 13 squeezed notes).",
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
