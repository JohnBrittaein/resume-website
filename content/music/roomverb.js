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
  summary: "A stereo reverb you design by drawing a floor plan, setting the ceiling height and materials, and placing a speaker and a pair of microphones.",
  cover: "/images/music/roomverb.png",
  coverAlt: "Roomverb floor plan with echo paths between the speaker and the listener",
  description:
    "Roomverb works out how a room would sound from its shape. Draw the floor plan by dragging the corners, set the ceiling height, choose what the walls, floor and ceiling are made of, and place the speaker and a pair of microphones. Then play a clap, a recording, a file or your own microphone through it.\n\n" +
    "The first echoes are calculated exactly: every path the sound can take off the walls, floor and ceiling on its way to each microphone, up to five bounces, with each material and the air taking away more of the highs or lows, in eight frequency bands. The two microphones are a real stereo pair, so each echo arrives from its own direction: the orange lines on the plan are the single bounces. Once the echoes are too many to trace, they blend into a tail that fades at the rate the room's volume and absorption give (Eyring's formula, with air absorption), separately in each band. A bathroom rings bright and short, carpet and curtains go dead, a metal tank rings for seconds, and a stone cathedral holds a note for ten.",
  role: "Sole developer.",
  tools: ["JavaScript (Web Audio)"],
  skills: ["Room acoustics", "Image-source method", "Stereo microphone technique", "Digital signal processing"],
};
