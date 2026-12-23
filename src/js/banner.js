// Homepage banner: crossfades between featured slides. Pauses on hover/focus,
// swipes on touch, and never auto-advances for people who prefer reduced motion.
document.querySelectorAll("[data-banner]").forEach((root) => {
  const slides = [...root.querySelectorAll("[data-slide]")];
  if (slides.length < 2) return;
  const dots = [...root.querySelectorAll("[data-banner-dot]")];
  const pauseBtn = root.querySelector("[data-banner-pause]");
  const DELAY = 6000;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let current = 0, timer = null, hovering = false, paused = still;

  const show = (n) => {
    current = (n + slides.length) % slides.length;
    slides.forEach((s, i) => {
      const on = i === current;
      s.classList.toggle("is-active", on);
      s.toggleAttribute("aria-hidden", !on);
      if (on) s.removeAttribute("tabindex");
      else s.setAttribute("tabindex", "-1");
    });
    dots.forEach((d, i) => (i === current ? d.setAttribute("aria-current", "true") : d.removeAttribute("aria-current")));
  };
  const stop = () => { clearTimeout(timer); timer = null; };
  const schedule = () => {
    stop();
    if (!paused && !hovering && !document.hidden) timer = setTimeout(() => { show(current + 1); schedule(); }, DELAY);
  };
  const go = (n) => { show(n); schedule(); };
  const setPaused = (p) => {
    paused = p;
    if (pauseBtn) {
      pauseBtn.textContent = p ? "▶" : "❚❚";
      pauseBtn.setAttribute("aria-label", p ? "Play slideshow" : "Pause slideshow");
    }
    schedule();
  };

  root.classList.add("is-live");
  show(0);
  setPaused(paused);

  root.querySelector("[data-banner-prev]")?.addEventListener("click", () => go(current - 1));
  root.querySelector("[data-banner-next]")?.addEventListener("click", () => go(current + 1));
  dots.forEach((d) => d.addEventListener("click", () => go(+d.dataset.bannerDot)));
  pauseBtn?.addEventListener("click", () => setPaused(!paused));

  root.addEventListener("mouseenter", () => { hovering = true; stop(); });
  root.addEventListener("mouseleave", () => { hovering = false; schedule(); });
  root.addEventListener("focusin", () => { hovering = true; stop(); });
  root.addEventListener("focusout", (e) => { if (!root.contains(e.relatedTarget)) { hovering = false; schedule(); } });
  document.addEventListener("visibilitychange", schedule);

  root.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") go(current - 1);
    if (e.key === "ArrowRight") go(current + 1);
  });

  // Swipe on touch screens; a horizontal drag of 40px+ changes slide and cancels the tap.
  let x0 = null, y0 = null, swiped = false;
  root.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; swiped = false; }, { passive: true });
  root.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { swiped = true; go(current + (dx < 0 ? 1 : -1)); }
    x0 = null;
  });
  root.addEventListener("click", (e) => { if (swiped && e.target.closest("[data-slide]")) { e.preventDefault(); swiped = false; } }, true);
});
