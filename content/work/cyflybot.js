export default {
  title: "CYFLYBOT",
  subtitle: "Senior Design Project",
  category: "robotics",
  date: "2026", // Iowa State senior design team sddec26-11
  featured: true,
  order: 1,
  summary: "A ground robot carries a drone down warehouse aisles; the drone launches, scans the high shelves, and lands back on the rover.",
  cover: "/images/projects/cyflybot-test-arena.png",
  coverAlt: "CyRover with its landing pad on the floor of the test arena, CyFly hovering behind it, and ArUco markers on stacked boxes",
  description:
    "A coordinated ground–air robot team that finds inventory on high warehouse shelves. Counting stock meters up usually means ladders and lifts, and existing warehouse robots need new infrastructure and big budgets. CYFLYBOT works in an existing building with nothing added.\n\n" +
    "**CyRover**, a ground robot, carries **CyFly**, a small drone, between shelves. The drone's battery only allows short flights, so it rides on the rover and takes off only to scan: it launches, finds the item's ArUco marker on the shelf, and lands back on the rover's pad. One operator runs everything from **CyHome**, a web dashboard with the live map, camera feeds and a queue of item searches.",
  problem:
    "Ground robots navigate well but can't see high shelves; drones reach any height but can't fly long or far. Existing systems such as Amazon's Kiva and Ocado's Hive require purpose-built infrastructure.",
  solution:
    "A ferry strategy: the rover maps the warehouse with LiDAR (SLAM Toolbox), navigates with Nav2 and parks at each shelf using its ArUco markers. The drone takes its starting position from the rover's place on the map, markers correct its drift in flight, and its down camera centers it over the rover's landing pad, so no external tracking system is needed. Everything communicates over ROS 2.",
  results:
    "All three subsystems were built and integrated. The rover maps and navigates autonomously, all three cameras detect shelf, item and landing-pad markers live, and the full search mission runs end to end in a Gazebo simulation using the real Crazyflie flight firmware. On hardware, CyFly first flew on December 6 and went on to complete the full ferry cycle: riding on CyRover, launching, and landing back on the rover's pad.",
  details: [
    "CyRover: Waveshare WAVE ROVER, Raspberry Pi 5 running ROS 2 Humble, D500 LiDAR, stereo camera and landing pad.",
    "CyFly: Crazyflie 2.1 Brushless with a Flow Deck v2 and a custom imaging deck of two XIAO ESP32-S3 cameras, one facing forward to scan shelves and one facing down to land. Only one runs at a time, which stopped brownouts.",
    "CyHome: FastAPI backend, PostgreSQL database and a web dashboard to queue searches, cancel and recover missions, take manual control and emergency-stop.",
    "Simulation first: Gazebo and CrazySim run the real flight firmware on the same ROS 2 topics, all inside Docker so every team member works in the same environment.",
  ],
  role:
    "Hardware subgroup lead: led the embedded systems and hardware work, including the drone's custom dual-camera imaging deck, CyFly operation and Crazyflie integration, and 3D modeling.",
  skills: ["Embedded systems", "PCB/hardware design", "Drone integration", "ROS 2", "Multi-agent robotics", "3D modeling", "Team leadership"],
  tools: ["Crazyflie 2.1 Brushless", "Crazyswarm2", "XIAO ESP32-S3", "ROS 2 Humble", "Nav2", "SLAM Toolbox", "Gazebo / CrazySim", "Raspberry Pi 5", "Docker"],
  collaborators: [
    { name: "Tu Reh, Ping Wu, Caleb Sanchez, Daniel Bieber, Jake Nickel, Mitch Fowler", role: "Team" },
    { name: "Dr. Diane Rover and Dr. Phillip Jones", role: "Advisors" },
  ],
  images: [
    { src: "/images/projects/cyflybot-test-arena.png", alt: "CyRover with its landing pad on the floor of the test arena, CyFly hovering behind it, and ArUco markers on stacked boxes", caption: "The real system in the test arena" },
    { src: "/images/projects/cyflybot-architecture.png", alt: "System architecture: CyHome laptop running the dashboard, FastAPI, PostgreSQL and ROS 2 nodes, linked to CyRover over Wi-Fi and CyFly over radio", caption: "System architecture" },
    { src: "/images/projects/CyFlyBotLogo_v1.png", alt: "CYFLYBOT logo: a drone above a stylized tornado" },
  ],
  links: [{ label: "Project website", url: "https://sddec26-11.sd.ece.iastate.edu/" }],
  documents: [
    { label: "Project poster", file: "/documents/senior-design/CyFlyBot_Poster.pdf" },
    { label: "Final design document", file: "/documents/senior-design/Design_Document_sddec26-11_FINAL.pdf" },
    { label: "Faculty presentation", file: "/documents/senior-design/CYFLYBOT Faculty Presentation.pdf" },
  ],
};
