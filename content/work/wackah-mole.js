// From the "Wackah Mole" card on the previous site (origin/main).
export default {
  title: "Wackah Mole",
  category: "machine-learning",
  featured: false,
  order: 5,
  summary: "A whack-a-mole game where the moles use reinforcement learning to avoid the player. Playable in the browser.",
  game: "wackah-mole",
  labOrder: 4,
  cover: "/images/projects/WackahMolePreview.jpg",
  description:
    "A whack-a-mole style Android game where the mole's behavior is driven by a reinforcement learning algorithm rather than scripted movement, with animated sprites, a game timer, and score tracking.\n\nThe game above is a browser version of the original Java code with the same Q-learning setup. The state is the hole a mole is in, and the actions are hide, attack, or pop up in one of the 15 holes, with a learning rate of 0.1, discount of 0.9 and 30% exploration. A mole gets -1 for being hit, +0.5 for escaping and +1 for biting the player, so over time the moles favor the holes the player is slowest to reach. All moles share one Q-table, which is saved in the browser between visits.",
  role: 'Team member (3-person team): designed the mole\'s reinforcement-learning "brain," created the game art, and implemented the gameplay logic.',
  skills: ["Reinforcement learning", "Android development", "Game art and asset design", "Game loop design"],
  tools: ["Java", "Android Studio", "Gradle", "JavaScript (web port)"],
  links: [{ label: "GitHub repository", url: "https://github.com/JohnBrittaein/Wackah_Mole" }],
};
