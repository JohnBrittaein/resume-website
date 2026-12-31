// Browser reverb that models a drawn room. Lives in Music next to the other instruments.
export default {
  title: "Roomverb",
  subtitle: "Draw a room, hear it",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  labOrder: 2,
  order: 10,
  roomverb: true,
  summary: "A stereo reverb you design by drawing a room: its walls, straight or curved, its height, materials and furniture. A slider turns one room into another while it plays.",
  cover: "/images/music/roomverb.png",
  coverAlt: "Roomverb: the floor plan of a round stone hall with four pillars, and a clap spreading from the speaker to the listener",
  description:
    "Roomverb works out how a room would sound from its shape. Draw the floor plan by dragging the corners, bend the walls, add boxes and round objects, set the ceiling height, choose what everything is made of, and place the speaker and a pair of microphones. Then clap, or play a microphone or interface through it.\n\n" +
    "There are two rooms, A and B, and a slider between them. On the way the walls, height, materials, furniture, speaker and microphones all move together, and the sound follows without a break. The arrows step through the presets. In [Patchy Lab](/lab/patch-bay/), where Roomverb is a module, an LFO or a MIDI controller can move the slider and the knobs.\n\n" +
    "The first echoes are calculated exactly: every path the sound can take off the walls, floor and ceiling on its way to each microphone, up to five bounces, with each material and the air taking away more of the highs or lows, in eight frequency bands. The two microphones are a real stereo pair, so each echo arrives from its own direction: the orange lines on the plan are the single bounces. Once the echoes are too many to trace, they blend into a tail that fades at the rate the room's volume and absorption give (Eyring's formula, with air absorption), separately in each band. A bathroom rings bright and short, carpet and curtains go dead, a metal tank rings for seconds, and a stone cathedral holds a note for ten.\n\n" +
    "The rest of the sound is physically modelled too. Rough surfaces and furniture scatter part of what they reflect, and that scattered sound and the whole decay are ray traced in 3D, so a room with its absorption all in one place decays the way it really would. Sound bends round the edges of furniture and round the inside corner of an L-shaped room (diffraction) instead of stopping dead or passing through. With the Head mics, the direct sound and the first echoes are filtered by measured ears (the MIT Media Lab's KEMAR recordings, by Bill Gardner and Keith Martin), so sounds come from in front, behind, above and below. In small and medium rooms the bass below about 250 Hz comes from a wave simulation of the room, so its resonances (the boomy notes of a small room) are there. Moving anything updates the sound as you drag; the full calculation follows when you let go.\n\n" +
    "The sound is written in C++ and compiled to WebAssembly for the browser.",
  role: "Sole developer.",
  tools: ["C++", "WebAssembly", "JavaScript (Web Audio, AudioWorklet)"],
  skills: ["Room acoustics", "Image-source method", "Ray tracing", "Finite-difference wave simulation", "Binaural audio (HRTF)", "Digital signal processing"],
};
