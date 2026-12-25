// Browser reverb that models a drawn room. Lives in Music next to the other instruments.
export default {
  title: "Roomverb",
  subtitle: "Draw a room, hear it",
  category: "instruments",
  alsoIn: ["work"],
  workCategory: "audio-tech",
  date: "2026-12",
  order: 10,
  roomverb: true,
  summary: "A reverb you design by drawing a floor plan, setting the ceiling height and materials, and placing a speaker and a listener.",
  cover: "/images/music/roomverb.png",
  coverAlt: "Roomverb floor plan with echo paths between the speaker and the listener",
  description:
    "Roomverb works out how a room would sound from its shape. Draw the floor plan by dragging the corners, set the ceiling height, choose what the walls, floor and ceiling are made of, and place the speaker and the listener. Then play a clap, a file or your microphone through it.\n\n" +
    "The first echoes are calculated exactly: every path the sound can take off one, two or three surfaces on its way to each ear, with each material taking away more of the highs or lows. The orange lines on the plan are the single bounces. After that the echoes blur into a tail, which fades at the rate the room's size and materials give (Sabine's formula), separately for low, middle and high frequencies. A bathroom rings bright and short, carpet and curtains go dead, and a stone cathedral holds a note for seconds.",
  role: "Sole developer.",
  tools: ["JavaScript (Web Audio)"],
  skills: ["Room acoustics", "Digital signal processing", "Interface design"],
};
