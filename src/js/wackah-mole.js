// Wackah Mole: browser port of the Android game (CPRE 3880, github.com/JohnBrittaein/Wackah_Mole).
// The moles share one Q-learning brain (same constants as MoleBrain.java). State = the hole a
// mole is in; actions = hide, attack, or pop up in one of 15 holes. Getting hit is -1, escaping
// is +0.5, biting the player is +1, so the moles drift toward the holes you are slowest to reach.
// The brain is saved in localStorage, so the moles keep learning across visits.
document.querySelectorAll("[data-wackah]").forEach((root) => {
  const field = root.querySelector("[data-wm-field]");
  const overlay = root.querySelector("[data-wm-overlay]");
  const msg = root.querySelector("[data-wm-msg]");
  const startBtn = root.querySelector("[data-wm-start]");
  const out = (k) => root.querySelector(`[data-wm-${k}]`);
  const asset = (f) => root.dataset.wackah + f;

  // Hole openings as fractions of the field (measured from environment.png).
  const HOLES = [
    [0.325, 0.322], [0.663, 0.335], [0.212, 0.428], [0.56, 0.42], [0.172, 0.543],
    [0.36, 0.5], [0.673, 0.512], [0.478, 0.603], [0.713, 0.632], [0.648, 0.732],
    [0.385, 0.712], [0.352, 0.81], [0.567, 0.808], [0.818, 0.808], [0.718, 0.885],
  ];
  const N = HOLES.length, A = N + 2, HIDE = 0, ATTACK = 1;
  const LEARNING_RATE = 0.1, DISCOUNT = 0.9, EPSILON = 0.3;
  const VISIBLE_MS = 900, BASE_INTERVAL = 1500, MIN_INTERVAL = 1200, TIME_MULT = 0.01;
  const SCORE_THRESH = 300, MAX_HEALTH = 5;
  const BRAIN_KEY = "wackah-mole-brain-v1", BEST_KEY = "wackah-mole-best";

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  };

  // ---- Brain -------------------------------------------------------------------------------
  let Q = new Float64Array(N * A), updates = 0;
  try {
    const saved = JSON.parse(store.get(BRAIN_KEY));
    if (saved && saved.q.length === N * A) { Q = Float64Array.from(saved.q); updates = saved.updates | 0; }
  } catch { /* start fresh */ }
  const saveBrain = () => store.set(BRAIN_KEY, JSON.stringify({ q: Array.from(Q, (v) => +v.toFixed(4)), updates }));

  const bestAction = (s) => {
    let best = -Infinity, picks = [];
    for (let a = 0; a < A; a++) {
      const v = Q[s * A + a];
      if (v > best) { best = v; picks = [a]; } else if (v === best) picks.push(a);
    }
    return picks[(Math.random() * picks.length) | 0]; // random tie-break, so a blank brain still explores
  };
  const maxQ = (s) => { let m = -Infinity; for (let a = 0; a < A; a++) m = Math.max(m, Q[s * A + a]); return m; };
  const decide = (s) => (Math.random() < EPSILON ? (Math.random() * A) | 0 : bestAction(s));
  const learn = (s, a, reward, next) => {
    const i = s * A + a;
    Q[i] += LEARNING_RATE * (reward + DISCOUNT * maxQ(next) - Q[i]);
    updates++;
    if (updates % 10 === 0) saveBrain();
    drawBrain();
  };

  // ---- Board -------------------------------------------------------------------------------
  const holes = HOLES.map(([x, y], i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "whack__hole";
    b.style.left = x * 100 + "%";
    b.style.top = y * 100 + "%";
    b.setAttribute("aria-label", `Hole ${i + 1}`);
    b.tabIndex = -1;
    b.innerHTML = `<span class="whack__heat"></span><span class="whack__clip"><img class="whack__mole" src="${asset("mole.png")}" alt="" draggable="false"></span>`;
    field.append(b);
    return { el: b, img: b.querySelector("img"), mole: null };
  });

  const sound = (() => {
    const clips = { bonk: asset("bonk.wav"), woosh: asset("woosh.wav") };
    let on = store.get("wackah-mole-sound") !== "off";
    const btn = out("sound");
    const label = () => { btn.textContent = on ? "Sound: on" : "Sound: off"; btn.setAttribute("aria-pressed", String(on)); };
    btn.addEventListener("click", () => { on = !on; store.set("wackah-mole-sound", on ? "on" : "off"); label(); });
    label();
    return (name, volume = 0.5) => {
      if (!on) return;
      const a = new Audio(clips[name]);
      a.volume = volume;
      a.play().catch(() => {});
    };
  })();

  // ---- Game state --------------------------------------------------------------------------
  let moles = [], score = 0, health = MAX_HEALTH, interval = BASE_INTERVAL, nextMoleAt = SCORE_THRESH;
  let tickTimer = null, running = false;
  let best = +store.get(BEST_KEY) || 0;

  const render = () => {
    out("score").textContent = score;
    out("best").textContent = best;
    out("moles").textContent = moles.length || 1;
    const bar = out("health");
    bar.style.setProperty("--health", health / MAX_HEALTH);
    // Health bar colours from the original: green, yellow, orange, red.
    bar.dataset.level = health >= 4 ? "ok" : health === 3 ? "warn" : health === 2 ? "low" : "crit";
    bar.setAttribute("aria-valuenow", health);
  };

  const floatText = (hole, text, kind) => {
    const t = document.createElement("span");
    t.className = `whack__float whack__float--${kind}`;
    t.textContent = text;
    t.style.left = hole.el.style.left;
    t.style.top = hole.el.style.top;
    field.append(t);
    t.addEventListener("animationend", () => t.remove());
  };

  const shake = () => {
    field.classList.remove("is-shaking");
    void field.offsetWidth;
    field.classList.add("is-shaking");
  };

  const show = (m, pos, attacking) => {
    m.pos = pos;
    m.state = attacking ? "attack" : "up";
    const h = holes[pos];
    h.mole = m;
    h.img.src = asset(attacking ? "angry_mole.png" : "mole.png");
    h.el.classList.add(attacking ? "is-attack" : "is-up");
    h.el.tabIndex = 0;
    sound("woosh", 0.25);
    m.timer = setTimeout(() => escape(m), VISIBLE_MS);
  };

  const lower = (m) => {
    const h = holes[m.pos];
    clearTimeout(m.timer);
    if (h.mole === m) h.mole = null;
    h.el.classList.remove("is-up", "is-attack", "is-hit");
    h.el.tabIndex = -1;
    m.state = "down";
  };

  // A mole went back down without being touched.
  const escape = (m) => {
    if (!running) return;
    const wasAttack = m.state === "attack";
    lower(m);
    if (wasAttack) { learn(m.s, m.a, 0, m.pos); return; } // an ignored attack earns nothing
    learn(m.s, m.a, 0.5, m.pos);
    health--;
    shake();
    render();
    if (health <= 0) gameOver();
  };

  const whack = (hole) => {
    const m = hole.mole;
    if (!running || !m) return;
    if (m.state === "up") {
      m.state = "hit";
      clearTimeout(m.timer);
      score += 100;
      learn(m.s, m.a, -1, m.pos);
      hole.img.src = asset("angry_mole.png");
      hole.el.classList.add("is-hit");
      sound("bonk", 0.6);
      floatText(hole, "+100", "good");
      setTimeout(() => lower(m), 220);
    } else if (m.state === "attack") {
      m.state = "hit";
      clearTimeout(m.timer);
      score = Math.max(0, score - 50);
      health--;
      learn(m.s, m.a, 1, m.pos);
      floatText(hole, "Bit you! \u221250", "bad");
      shake();
      setTimeout(() => lower(m), 220);
      if (health <= 0) gameOver();
    }
    render();
  };

  holes.forEach((h) => {
    h.el.addEventListener("pointerdown", (e) => { e.preventDefault(); whack(h); });
    h.el.addEventListener("click", (e) => { if (e.detail === 0) whack(h); }); // keyboard
  });

  const tick = () => {
    if (!running) return;
    if (score >= nextMoleAt && moles.length < N) {
      moles.push({ pos: (Math.random() * N) | 0, state: "down" });
      nextMoleAt += SCORE_THRESH;
      render();
    }
    for (const m of moles) {
      if (m.state !== "down") continue;
      const s = m.pos, a = decide(s);
      m.s = s; m.a = a;
      if (a === HIDE) { learn(s, a, 0, s); continue; }
      const pos = a === ATTACK ? s : a - 2;
      if (holes[pos].mole) { learn(s, a, 0, s); continue; } // hole taken: nothing happens
      show(m, pos, a === ATTACK);
    }
    interval = Math.max(MIN_INTERVAL, interval - TIME_MULT * score);
    tickTimer = setTimeout(tick, interval);
  };

  const clearBoard = () => {
    clearTimeout(tickTimer);
    moles.forEach((m) => { if (m.state !== "down") lower(m); });
  };

  const start = () => {
    clearBoard();
    moles = [{ pos: (Math.random() * N) | 0, state: "down" }];
    score = 0; health = MAX_HEALTH; interval = BASE_INTERVAL; nextMoleAt = SCORE_THRESH;
    running = true;
    overlay.hidden = true;
    root.classList.add("is-playing");
    render();
    tickTimer = setTimeout(tick, 500);
  };

  const gameOver = () => {
    running = false;
    clearBoard();
    root.classList.remove("is-playing");
    const record = score > best;
    if (record) { best = score; store.set(BEST_KEY, String(best)); }
    saveBrain();
    render();
    msg.innerHTML = `<strong class="whack__big">Game over</strong>Score ${score}${record ? " \u00b7 new best!" : ` \u00b7 best ${best}`}<br>The moles just learned a little more about you.`;
    startBtn.textContent = "Play again";
    overlay.hidden = false;
    startBtn.focus({ preventScroll: true });
  };

  // Pause when the tab is hidden, so the moles can't win while you're away.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden || !running) return;
    running = false;
    clearBoard();
    root.classList.remove("is-playing");
    msg.innerHTML = `<strong class="whack__big">Paused</strong>Score ${score}`;
    startBtn.textContent = "Resume";
    startBtn.dataset.resume = "1";
    overlay.hidden = false;
  });

  startBtn.addEventListener("click", () => {
    if (startBtn.dataset.resume) {
      delete startBtn.dataset.resume;
      running = true;
      overlay.hidden = true;
      root.classList.add("is-playing");
      tickTimer = setTimeout(tick, 500);
      return;
    }
    start();
  });

  // ---- Brain view --------------------------------------------------------------------------
  const brainToggle = out("brain-toggle");
  function drawBrain() {
    out("updates").textContent = updates.toLocaleString();
    if (!brainToggle.checked) return;
    // How much the moles like popping up in each hole, averaged over every state they could be in.
    const pref = holes.map((_, h) => { let t = 0; for (let s = 0; s < N; s++) t += Q[s * A + h + 2]; return t / N; });
    const scale = Math.max(1e-6, ...pref.map(Math.abs));
    holes.forEach((h, i) => h.el.style.setProperty("--heat", (pref[i] / scale).toFixed(3)));
  }
  brainToggle.addEventListener("change", () => {
    field.classList.toggle("show-brain", brainToggle.checked);
    drawBrain();
  });
  out("reset").addEventListener("click", () => {
    Q = new Float64Array(N * A);
    updates = 0;
    saveBrain();
    drawBrain();
  });

  render();
  drawBrain();
  root.classList.add("is-ready");
});
