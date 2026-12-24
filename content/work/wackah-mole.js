// From the "Wackah Mole" card on the previous site (origin/main).
export default {
  title: "Wackah Mole",
  category: "machine-learning",
  featured: false,
  order: 5,
  summary: "A whack-a-mole game where the moles learn from you with reinforcement learning. Play it right here.",
  game: "wackah-mole",
  cover: "/images/projects/WackahMolePreview.jpg",
  description:
    "A whack-a-mole style Android game where the mole's behavior is driven by a reinforcement learning algorithm rather than scripted movement, with animated sprites, a game timer, and score tracking.\n\nThe version above is a browser port of the original Java code. It keeps the same Q-learning setup: the state is the hole a mole is in, the actions are hide, attack, or pop up in any of the 15 holes, and the learning rate (0.1), discount (0.9) and exploration rate (30%) match the app. Getting bonked costs a mole -1, escaping earns +0.5 and biting you earns +1, so over time the moles drift toward the holes you're slowest to reach. In the web version all the moles share one brain, saved in your browser so it keeps learning between visits.",
  role: 'Team member (3-person team): designed the mole\'s reinforcement-learning "brain," created the game art, and implemented the gameplay logic.',
  skills: ["Reinforcement learning", "Android development", "Game art and asset design", "Game loop design"],
  tools: ["Java", "Android Studio", "Gradle", "JavaScript (web port)"],
  images: [{ src: "/images/projects/WackahMolePreview.jpg", alt: "Wackah Mole whack-a-mole game preview" }],
  links: [{ label: "GitHub repository", url: "https://github.com/JohnBrittaein/Wackah_Mole" }],
};
