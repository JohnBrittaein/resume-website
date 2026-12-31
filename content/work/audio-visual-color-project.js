// Music research project. Lives in Work (it has screenshots, which Work pages show)
// and is cross-listed in Music → Instruments.
export default {
  title: "Audio Visual Color Project",
  subtitle: "Music research",
  status: "in-progress",
  category: "audio-tech",
  alsoIn: ["music"],
  musicCategory: "instruments",
  date: "2026",
  order: 1,
  labOrder: 7,
  labKind: "Instrument",
  patch: { key: "av-color" },
  summary: "A Max engine and a browser studio that turn geometric drawings into music.",
  cover: "/images/projects/avc-geometry-editor.png",
  description:
    "A studio for composing with colored shapes. You draw on a grid, and the drawing is the score: when you press play, a line sweeps across the picture and every shape it touches plays a note. How a shape looks decides how it sounds. By default, height on the page is pitch and left to right is time, and any other property (color, width, brightness) can be connected to any sound or visual parameter.\n\n" +
    "It works in both directions. The drawing makes music, through the built-in synth or through Max and any MIDI instrument, and music can play the drawing: Max, a MIDI keyboard or a written sequence of commands can light up and transform chosen shapes in real time.\n\n" +
    "Pieces are built from the ground up: objects pinned to points on a warpable grid, grouped into **phrases**, and then transformed into the next phrase (mirrored, flipped, turned, stretched, repeated, recolored, redrawn with other shapes). A mirrored phrase plays backwards; a flipped one plays upside down. Visual references include Josef Albers, Piet Mondrian and Richard Paul Lohse; one test piece is an SVG import of Albers' *Fugue*.",
  details: [
    "Address vs. position: every shape has an ID, a grid address and a pixel position, so shapes can move or be redrawn without losing their identity.",
    "Combinatorics tables (vobjects, vgraphs, links, vdata) keep where a shape is separate from what it is drawn as, so a whole phrase or color can be redrawn as another geometry at once.",
    "One engine in plain JavaScript runs both in Max (as a v8ui object) and in the web studio, with a custom geometry editor for drawing new outlines.",
    "Connections map any shape property to sound or visuals, with envelopes, multiple play lines (canons, ripples), phrase-jump tables, morphing and rule-based growth.",
    "Web MIDI and Max integration: each shape is a note plus CCs; knobs, notes and stored command sequences drive the piece.",
  ],
  role: "Sole developer: designed and built the engine, the studio, and the Max patch, with weekly research meetings shaping the design.",
  tools: ["Cycling '74 Max", "JavaScript", "Web MIDI", "Python (build script)", "SVG"],
  skills: ["Algorithmic composition", "Generative graphics", "Real-time audio/MIDI", "UI design", "Data modeling"],
  video: [
    { youtube: "bjIDM_0kh7M", title: "Audio Visual Color Project demo" },
    { youtube: "okI3FNkWGEc", aspect: "9/16", title: "Audio Visual Color Project short", caption: "short" },
  ],
  images: [
    { src: "/images/projects/avc-geometry-editor.png", alt: "The studio's combine tab with a custom arrow-shaped geometry being drawn on an 8 by 8 grid", caption: "Drawing a new geometry" },
    { src: "/images/projects/avc-connections.png", alt: "List of connections such as pitch from height on page and loudness from color brightness", caption: "Connections: shape properties mapped to sound and visuals" },
    { src: "/images/projects/avc-play.png", alt: "Play tab with tempo, play line settings and a phrase-jump table", caption: "Play settings and phrase jumps" },
    { src: "/images/projects/avc-build-panel.png", alt: "The build panel of the studio", caption: "Build panel" },
  ],
  documents: [{ label: "Technical documentation", file: "/documents/reports/Audio_Visual_Color_Technical_Docs.pdf" }],
};
