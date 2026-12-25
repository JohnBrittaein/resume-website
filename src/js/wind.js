// Browser version of the Wind Generator (MUS 4460 Unit 2, Reaktor) on /music/wind-generator/.
// Pink Noise -> HP 80 Hz -> LP (Body) -> Peak EQ (Air, Openness, Pitch) -> LP 3.5 kHz -> Output,
// with Turbulence: slow random drift on the main controls, never a repeating loop.
document.querySelectorAll("[data-wind]").forEach((root) => {
  const base = root.dataset.wind;
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const val = {};
  const knobs = {};
  $$("[data-ac-knob]").forEach((el) => {
    const name = el.querySelector("input").dataset.windParam;
    knobs[name] = AudioCore.knob(el, (v) => { val[name] = v; apply(); });
    val[name] = knobs[name].get();
  });
  const lerpExp = (lo, hi, x) => lo * Math.pow(hi / lo, x);

  // ---------- audio ----------
  let nodes = null, ready = null;
  function build() {
    if (ready) return ready;
    ready = (async () => {
      const ctx = await AudioCore.wake();
      await ctx.audioWorklet.addModule(base + "wind-worklet.js");
      const noise = new AudioWorkletNode(ctx, "wind-noise", { numberOfInputs: 0, outputChannelCount: [2] });
      const input = ctx.createGain();
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 80; hp.Q.value = 0.707;
      const body = ctx.createBiquadFilter(); body.type = "lowpass"; body.Q.value = 0.707;
      const peak = ctx.createBiquadFilter(); peak.type = "peaking";
      const soft = ctx.createBiquadFilter(); soft.type = "lowpass"; soft.frequency.value = 3500; soft.Q.value = 0.707;
      const out = ctx.createGain();
      const split = ctx.createChannelSplitter(2), mL = ctx.createAnalyser(), mR = ctx.createAnalyser();
      mL.fftSize = mR.fftSize = 1024;
      noise.connect(input).connect(hp).connect(body).connect(peak).connect(soft).connect(out);
      out.connect(ctx.destination);
      out.connect(split); split.connect(mL, 0); split.connect(mR, 1);
      nodes = { ctx, noise, input, body, peak, out, mL, mR };
      AudioCore.publish("Wind Generator", out);
      apply(true);
      return nodes;
    })();
    return ready;
  }

  // ---------- turbulence: smooth random drift (cosine-interpolated random targets) ----------
  const drift = ["air", "pitch", "body", "open"].map(() => ({ a: 0, b: Math.random() * 2 - 1, t: 1 }));
  let mod = [0, 0, 0, 0], last = performance.now();
  function stepTurbulence(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const rate = lerpExp(0.05, 3, val.speed / 100); // new targets per second
    drift.forEach((d, i) => {
      d.t += dt * rate * (0.7 + 0.3 * i / 3);
      if (d.t >= 1) { d.t -= 1; d.a = d.b; d.b = Math.random() * 2 - 1; }
      mod[i] = d.a + (d.b - d.a) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, d.t)));
    });
  }

  // controls (0..100) -> filter settings, with turbulence pushing each around its setting
  let on = true;
  function apply(now) {
    if (!nodes) return;
    const I = val.intensity / 100, t = nodes.ctx.currentTime, tc = now === true ? 0.01 : 0.05;
    const air = Math.max(0, Math.min(1, val.air / 100 + mod[0] * I * 0.45));
    const pitch = Math.max(0, Math.min(1, val.pitch / 100 + mod[1] * I * 0.35));
    const body = Math.max(0, Math.min(1, val.body / 100 + mod[2] * I * 0.3));
    const open = Math.max(0, Math.min(1, val.open / 100 + mod[3] * I * 0.2));
    nodes.peak.gain.setTargetAtTime(air * 30, t, tc);                       // Air: boost of the peak
    nodes.peak.Q.setTargetAtTime(lerpExp(28, 0.6, open), t, tc);            // Openness: wide open = low resonance
    nodes.peak.frequency.setTargetAtTime(lerpExp(140, 2600, pitch), t, tc); // Pitch: centre frequency
    nodes.body.frequency.setTargetAtTime(lerpExp(250, 12000, body), t, tc); // Body: first low-pass
    // more air also means more wind overall
    nodes.input.gain.setTargetAtTime((val.input / 100) * (0.25 + 0.75 * air), t, tc);
    nodes.out.gain.setTargetAtTime(on ? Math.pow(val.output / 100, 2) * 0.5 : 0, t, 0.03);
    nodes.noise.port.postMessage({ width: val.width / 100 });
    windLevel = air;
  }

  // ---------- panel: fan, meters, turbulence light ----------
  const fan = $("[data-wind-fan]"), fg = fan.getContext("2d"), meters = $$("[data-wind-meter]"), led = $("[data-wind-led]");
  const strip = new Image();
  strip.src = base + "fan-strip.jpg";
  const FRAMES = 65;
  var frame = 0, windLevel = 0, spin = 0;
  const td = new Float32Array(1024), lv = [0, 0];
  function frameLoop(now) {
    requestAnimationFrame(frameLoop);
    if (nodes && on) { stepTurbulence(now); apply(); }
    // levels
    if (nodes) [nodes.mL, nodes.mR].forEach((a, c) => {
      a.getFloatTimeDomainData(td);
      let pk = 0; for (const v of td) pk = Math.max(pk, Math.abs(v));
      const x = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 48) / 48));
      lv[c] = x > lv[c] ? x : lv[c] * 0.9 + x * 0.1;
    });
    meters.forEach((m, c) => {
      const segs = m.children, n = segs.length, lit = Math.round(lv[c] * n);
      for (let i = 0; i < n; i++) segs[n - 1 - i].classList.toggle("is-on", i < lit);
    });
    // the fan spins with the wind: its speed follows the output level
    const target = nodes && on ? 0.15 + 1.6 * Math.max(lv[0], lv[1]) : 0;
    spin += (target - spin) * 0.05;
    frame = (frame + spin) % FRAMES;
    if (strip.complete && strip.naturalWidth) {
      const fh = strip.naturalHeight / FRAMES, W = fan.width = fan.clientWidth * 2, H = fan.height = fan.clientHeight * 2;
      const s = Math.min(W / strip.naturalWidth, H / fh), w = strip.naturalWidth * s, h = fh * s;
      fg.fillStyle = "#000"; fg.fillRect(0, 0, W, H);
      fg.drawImage(strip, 0, Math.floor(frame) * fh, strip.naturalWidth, fh, (W - w) / 2, (H - h) / 2, w, h);
    }
    if (led) led.style.opacity = nodes && on ? String(0.25 + 0.75 * Math.abs(mod[0]) * (val.intensity / 100)) : "0.15";
  }
  requestAnimationFrame(frameLoop);

  // ---------- switches and snapshots ----------
  const onBtn = $("[data-wind-on]"), colorBtn = $("[data-wind-color]");
  onBtn.addEventListener("click", async () => {
    if (!nodes) { await build(); on = true; }
    else on = !on;
    onBtn.setAttribute("aria-pressed", String(on));
    nodes.noise.port.postMessage({ on });
    apply();
  });
  colorBtn.addEventListener("click", () => {
    const pink = colorBtn.textContent.trim() !== "Pink";
    colorBtn.textContent = pink ? "Pink" : "White";
    if (nodes) nodes.noise.port.postMessage({ pink });
  });
  const SNAP = {
    "Windy Field": { air: 45, open: 88, pitch: 32, body: 55, speed: 18, intensity: 35, width: 75 },
    "Poorly Sealed Window": { air: 82, open: 8, pitch: 72, body: 62, speed: 30, intensity: 40, width: 35 },
    "Storms Coming": { air: 62, open: 55, pitch: 22, body: 30, speed: 42, intensity: 65, width: 70 },
    Hurricane: { air: 100, open: 50, pitch: 48, body: 78, speed: 92, intensity: 95, width: 90, input: 90 },
  };
  $$("[data-wind-snap]").forEach((b) => b.addEventListener("click", async () => {
    const s = SNAP[b.dataset.windSnap];
    for (const [k, v] of Object.entries(s)) if (knobs[k]) knobs[k].set(v);
    $$("[data-wind-snap]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    if (!nodes || !on) onBtn.click();
  }));
});
