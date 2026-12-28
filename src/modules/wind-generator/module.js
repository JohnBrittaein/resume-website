// Browser version of the Wind Generator (MUS 4460 Unit 2, Reaktor) on /music/wind-generator/.
// Pink Noise -> HP 80 Hz -> LP (Body) -> Peak EQ (Air, Openness, Pitch) -> LP 3.5 kHz -> Output,
// with Turbulence: slow random drift on the main controls, never a repeating loop. On top of the original:
// a second, quieter whistle, gusts that brighten and rumble as they swell, a fast flutter, the wind moving
// across the stereo field, and the level held steady (the whistle's boost is compensated, a slow leveler
// narrows the gusts) so it sits with the other modules instead of slamming the limiter.
function initWind(root, NAME = "Wind Generator") {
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
      const peak2 = ctx.createBiquadFilter(); peak2.type = "peaking";
      const rumbleLp = ctx.createBiquadFilter(); rumbleLp.type = "lowpass"; rumbleLp.frequency.value = 110; rumbleLp.Q.value = 0.9;
      const rumble = ctx.createGain(); rumble.gain.value = 0;
      const pan = ctx.createStereoPanner();
      const level = ctx.createDynamicsCompressor();
      level.threshold.value = -24; level.knee.value = 12; level.ratio.value = 4; level.attack.value = 0.08; level.release.value = 0.8;
      const unmake = ctx.createGain(); unmake.gain.value = 0.3; // the compressor adds its own make-up gain (about +10.8 dB here): take it back
      const soft = ctx.createBiquadFilter(); soft.type = "lowpass"; soft.frequency.value = 3500; soft.Q.value = 0.707;
      const out = ctx.createGain();
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -6; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = 0.003; lim.release.value = 0.15;
      const split = ctx.createChannelSplitter(2), mL = ctx.createAnalyser(), mR = ctx.createAnalyser();
      mL.fftSize = mR.fftSize = 1024;
      noise.connect(input).connect(hp).connect(body).connect(peak).connect(peak2).connect(soft).connect(pan).connect(out).connect(level).connect(unmake).connect(lim);
      input.connect(rumbleLp).connect(rumble).connect(pan);
      const port = ctx.createGain();
      port.gain.value = 2.2; // level calibration: up to the nominal level the other modules share
      lim.connect(port);
      lim.connect(split); split.connect(mL, 0); split.connect(mR, 1);
      nodes = { ctx, noise, input, body, peak, peak2, soft, rumble, pan, out, mL, mR };
      AudioCore.register(NAME, { out: AudioCore.safe(ctx, port) });
      apply(true);
      return nodes;
    })();
    return ready;
  }

  // ---------- turbulence: smooth random drift (cosine-interpolated random targets) ----------
  const drift = ["air", "pitch", "body", "open", "gust", "flutter", "pan", "whistle"].map(() => ({ a: 0, b: Math.random() * 2 - 1, t: 1 }));
  const RATE = [0.6, 2.4, 1.2, 1.0, 0.45, 9, 0.25, 1.7];
  let mod = [0, 0, 0, 0, 0, 0, 0, 0], last = performance.now();
  function stepTurbulence(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const rate = lerpExp(0.05, 3, val.speed / 100); // new targets per second
    drift.forEach((d, i) => {
      d.t += dt * rate * RATE[i];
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
    const pitch = Math.max(0, Math.min(1, val.pitch / 100 + mod[1] * I * 0.28));
    const gust = mod[4] * I, swell = Math.max(0, gust);
    const body = Math.max(0, Math.min(1, val.body / 100 + mod[2] * I * 0.3 + gust * 0.18));
    const open = Math.max(0, Math.min(1, val.open / 100 + mod[3] * I * 0.2));
    nodes.peak.gain.setTargetAtTime(air * 30, t, tc);                       // Air: boost of the peak
    nodes.peak.Q.setTargetAtTime(lerpExp(8, 0.8, open), t, tc);             // Openness: wide open = low resonance
    nodes.peak.frequency.setTargetAtTime(lerpExp(250, 3000, pitch), t, tc); // Pitch: centre frequency
    nodes.body.frequency.setTargetAtTime(lerpExp(200, 4000, body), t, tc);  // Body: first low-pass
    // a second whistle a little under a fifth above, quieter and drifting on its own
    const f1 = lerpExp(250, 3000, pitch), q1 = lerpExp(8, 0.8, open), g1 = air * 30, g2 = air * 16 * (0.6 + 0.4 * mod[7]), q2 = q1 * 1.4;
    nodes.peak2.frequency.setTargetAtTime(f1 * (1.45 + 0.12 * mod[7]), t, tc); nodes.peak2.Q.setTargetAtTime(q2, t, tc); nodes.peak2.gain.setTargetAtTime(g2, t, tc);
    // gusts open the top and push a low rumble; the wind wanders across the stereo field
    nodes.soft.frequency.setTargetAtTime(3500 * (1 + 0.6 * swell), t, tc);
    nodes.rumble.gain.setTargetAtTime(swell * swell * 0.9, t, 0.2);
    nodes.pan.pan.setTargetAtTime(mod[6] * 0.4 * (val.width / 100), t, 0.3);
    // the whistles add a lot of energy in their band: take most of it back so turning up Air brightens more than it booms
    const band = (g, q) => (Math.pow(10, g / 10) - 1) * (1.4 / q) / 6;
    const comp = Math.pow(1 + band(g1, q1) + band(g2, q2), -0.35);
    // more air also means more wind overall
    // gusts swell and drop the level as well (about +/-6 dB at the default Intensity)
    nodes.input.gain.setTargetAtTime((val.input / 100) * (0.25 + 0.75 * air) * comp * Math.pow(10, (14 * gust + 1.5 * I * mod[5]) / 20), t, 0.06);
    nodes.out.gain.setTargetAtTime(on ? Math.pow(val.output / 100, 2) * 0.35 : 0, t, 0.03);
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
    if (AudioCore.idle(root)) return; // the sound keeps drifting; only the drawing rests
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
    if (AudioCore.resting(root, spin < 0.001 && lv[0] < 0.002 && lv[1] < 0.002)) return;
    if (strip.complete && strip.naturalWidth) {
      const fh = strip.naturalHeight / FRAMES, [W, H] = AudioCore.fit(fan);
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
    const pink = colorBtn.dataset.color !== "pink";
    colorBtn.dataset.color = pink ? "pink" : "white";
    colorBtn.title = pink ? "Pink noise" : "White noise";
    colorBtn.setAttribute("aria-label", pink ? "Noise: pink" : "Noise: white");
    if (nodes) nodes.noise.port.postMessage({ pink });
  });
  const SNAP = {
    "Windy Field": { air: 45, open: 85, pitch: 42, body: 48, speed: 20, intensity: 35, width: 70, input: 80 },
    "Poorly Sealed Window": { air: 85, open: 5, pitch: 72, body: 70, speed: 30, intensity: 40, width: 35, input: 75 },
    "Storms Coming": { air: 62, open: 50, pitch: 35, body: 32, speed: 45, intensity: 65, width: 70, input: 85 },
    Hurricane: { air: 100, open: 45, pitch: 55, body: 72, speed: 90, intensity: 95, width: 90, input: 90 },
  };
  const snapSel = $("[data-wind-snapshot]");
  snapSel.addEventListener("change", () => {
    // Default: every knob back where it started
    const s = SNAP[snapSel.value] || Object.fromEntries(Object.keys(knobs).map((k) => [k, +root.querySelector(`[data-wind-param="${k}"]`)?.dataset.default]).filter(([, v]) => !Number.isNaN(v)));
    for (const [k, v] of Object.entries(s)) if (knobs[k]) knobs[k].set(v);
    if (!nodes || !on) onBtn.click();
  });
}
AudioCore.defineType("Wind Generator", initWind);
document.querySelectorAll("[data-wind]").forEach((r) => initWind(r));
