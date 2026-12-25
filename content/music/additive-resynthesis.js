// MUS 4460 final project. Lives in Music (it needs the before/after audio players)
// and is cross-listed in Work → Audio Tech, like the Max sequencer.
const dir = "/audiofiles/additive-resynthesis";
const pair = (label, name, ext = "m4a") => ({ label, tracks: [`${dir}/${name}-original.${ext}`, `${dir}/${name}-resynth.m4a`] });

export default {
  title: "Resynth",
  subtitle: "Additive resynthesizer, started as a MUS 4460 final project",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 1,
  order: 8,
  summary: "A browser synth that rebuilds recorded sounds from sine waves and noise. Record or upload samples, and it turns them into a playable instrument.",
  synth: true,
  cover: "/images/music/resynth-ui.png",
  coverAlt: "Resynth: a cello morphing into an otamatone, with its partials lit up and two keys held",
  description:
    "Resynth listens to a recording, measures the sine waves that make it up (its partials) and the noise left over, then plays the sound back from those measurements. Because it is rebuilt rather than played back, a note can be slowed down, held at one moment, made brighter, reshaped (odd or even harmonics, how fast the highs die away, its formants, a filter, or partial levels drawn by hand), retuned so its overtones form a chord, given the moving formants of another recording so it seems to talk, or blended into a different instrument. Sounds can also be painted from scratch as partials over time.\n\n" +
    "To make an instrument, record or upload a few notes. Resynth trims the silence, splits a long take into separate notes, works out each note's pitch, and maps them across the keyboard. Extra takes of the same note become round robins or soft and loud layers on their own. Instruments can be saved, exported and played with a computer keyboard or a MIDI controller. The presets are piano, cello, the wine glasses from the [Armonica instrument](/music/armonica-instrument/), an otamatone and throat singing.\n\n" +
    "It started as my MUS 4460 final project: a Python script that measured 64 partials from a sample, and a Reaktor synth that played them back. That version did well with steady tones like cello but could not make noisy sounds, such as the frog croak above. The browser version adds a noise layer, the attack of each note, stereo, looping, and support for several samples per instrument, so it now handles most recordings, including speech.\n\n" +
    "Each row above plays an original sample next to the Reaktor version's resynthesis.",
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
  role: "Sole developer: analyzer, synth engine and interface, plus the original Reaktor ensemble.",
  tools: ["Native Instruments Reaktor", "Python (NumPy, SciPy, librosa)", "JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Additive synthesis", "Spectral analysis", "Digital signal processing", "Reaktor event programming"],
  documents: [{ label: "Full project report", file: "/documents/reports/MUS4460_Additive_Resynthesis_Report.pdf" }],
};
