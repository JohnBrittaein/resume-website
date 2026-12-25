// avc-host.js: the engine as a patch bay module (src/js/avcolor.js uses it through AVC).
// The built-in synth is the studio's (studio/src/io.js), unchanged except that it plays into the module's
// output instead of the speakers: color is timbre (hue and saturation give the harmonics, lightness the
// filter), each note starts silent and fades in and out over 8 ms, overall volume follows how many notes
// sound, and at most MAX_VOICES sound at once.

let ac, master, echoIn;
const AHEAD = 0.03, FADE = 0.008, MAX_VOICES = 40, voices = [];
function setupSynth(context, out) {
  ac = context; master = ac.createGain(); master.gain.value = 0.4;
  const limit = ac.createDynamicsCompressor();
  limit.threshold.value = -12; limit.knee.value = 6; limit.ratio.value = 12; limit.attack.value = 0.003; limit.release.value = 0.2;
  master.connect(limit).connect(out);
  echoIn = ac.createGain(); const d = ac.createDelay(); d.delayTime.value = 0.36; const fb = ac.createGain(); fb.gain.value = 0.4;
  echoIn.connect(d); d.connect(fb).connect(d); d.connect(master);
}
function makeRoom(t) {
  voices.sort((p, q) => p.started - q.started);
  while (voices.length >= MAX_VOICES) {
    const old = voices.shift();
    old.edge.gain.cancelScheduledValues(t); old.edge.gain.setValueAtTime(old.edge.gain.value, t); old.edge.gain.linearRampToValueAtTime(0, t + 0.015);
    old.osc.stop(t + 0.02);
  }
}
function followLoudness(t) { master.gain.setTargetAtTime(0.4 / Math.sqrt(Math.max(1, voices.length / 6)), t, 0.08); }
const tones = new Map();
function toneFor([hue, saturation]) {
  const key = hue + "," + saturation;
  if (!tones.has(key)) {
    const strengths = [0, ...spectrum(hue, saturation)];
    tones.set(key, ac.createPeriodicWave(new Float32Array(strengths.length), Float32Array.from(strengths)));
  }
  return tones.get(key);
}
function synthNote({ s, shaped, gate, total }, timbre = [0, 0, 0.5]) {
  if (!ac) return;
  const t = ac.currentTime + AHEAD, o = ac.createOscillator(), f = ac.createBiquadFilter(), v = ac.createGain(), pan = ac.createStereoPanner(), send = ac.createGain();
  const edge = ac.createGain();
  v.gain.value = 0; edge.gain.value = 0;
  const brighter = 2 ** ((timbre[2] - 0.5) * 3), cutoff = hz => clamp(hz * brighter, 60, 18000);
  o.setPeriodicWave(toneFor(timbre)); o.frequency.value = 440 * 2 ** ((s.pitch - 69) / 12);
  f.type = "lowpass"; f.frequency.value = cutoff(s.cutoff);
  pan.pan.value = clamp(s.pan, -1, 1); send.gain.value = clamp(s.echo, 0, 1);
  const peak = s.loudness / 127 * 0.07, len = Math.max(0.08, total * 60 / settings.tempo), main = envById(1);
  const curve = (param, values) => param.setValueCurveAtTime(Float32Array.from(values), t, len);
  curve(v.gain, shaped.loudness
    ? shaped.loudness.map((x, i) => clamp(x, 0, 127) / 127 * 0.07 * envShape(main, i / 47 * total, gate))
    : Array.from({ length: 64 }, (_, i) => peak * envShape(main, i / 63 * total, gate)));
  const hz = m => 440 * 2 ** ((m - 69) / 12);
  if (shaped.pitch) curve(o.frequency, shaped.pitch.map(hz));
  if (shaped.cutoff) curve(f.frequency, shaped.cutoff.map(cutoff));
  if (shaped.pan) curve(pan.pan, shaped.pan.map(x => clamp(x, -1, 1)));
  if (shaped.echo) curve(send.gain, shaped.echo.map(x => clamp(x, 0, 1)));
  edge.gain.setValueAtTime(0, t); edge.gain.linearRampToValueAtTime(1, t + FADE);
  edge.gain.setValueAtTime(1, t + len - FADE); edge.gain.linearRampToValueAtTime(0, t + len);
  o.connect(f).connect(v).connect(edge).connect(pan); pan.connect(master); pan.connect(send).connect(echoIn);
  makeRoom(t);
  const voice = { osc: o, edge, started: t };
  voices.push(voice); followLoudness(t);
  o.start(t); o.stop(t + len + 0.05);
  o.onended = () => { o.disconnect(); pan.disconnect(); const i = voices.indexOf(voice); if (i >= 0) voices.splice(i, 1); followLoudness(ac.currentTime); };
}
