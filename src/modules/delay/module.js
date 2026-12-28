// Delay: a stereo ping-pong echo; each repeat passes a tone filter, a low cut and a little saturation.
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
  function initDelay(w, name) {
    const dIn = ctx.createGain(), dOut = ctx.createGain(), dDry = ctx.createGain(), dWet = ctx.createGain();
    const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = "explicit";
    const dl = ctx.createDelay(2), dr = ctx.createDelay(2), fbL = ctx.createGain(), fbR = ctx.createGain(), merge = ctx.createChannelMerger(2);
    // like the classic echoes: each repeat goes through a tone filter, a low cut and a little saturation,
    // so it darkens and warms instead of piling up harsh copies; the time wanders very slightly, like tape
    const loop = () => {
      const lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter(), sat = ctx.createWaveShaper(), n = 1024, c = new Float32Array(n);
      lp.type = "lowpass"; lp.Q.value = 0.4; hp.type = "highpass"; hp.frequency.value = 120; hp.Q.value = 0.5;
      const room = ctx.createGain(); room.gain.value = 1 / 4;
      for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 4; c[i] = Math.tanh(x * 1.4) / 1.4; } // unity slope: the repeats warm up, they don't grow
      sat.curve = c; sat.oversample = "2x";
      lp.connect(hp).connect(room).connect(sat);
      return { lp, hp, sat };
    };
    const A = loop(), B = loop();
    dIn.connect(dDry).connect(dOut); dIn.connect(mono).connect(dl);
    dl.connect(A.lp); A.sat.connect(fbL).connect(dr); dr.connect(B.lp); B.sat.connect(fbR).connect(dl);
    dl.connect(merge, 0, 0); dr.connect(merge, 0, 1); merge.connect(dWet).connect(dOut);
    const wob = ctx.createOscillator(), wobG = ctx.createGain(); wob.frequency.value = 0.35; wobG.gain.value = 0.0012; wob.connect(wobG); wobG.connect(dl.delayTime); wobG.connect(dr.delayTime); wob.start();
    AudioCore.register(name, { in: dIn, out: AudioCore.safe(ctx, dOut) });
    const ease = (prm, v, tau = 0.03) => prm.setTargetAtTime(v, ctx.currentTime, tau);
    bindKnobs(w, name, {
      "delay-time": (v) => { const t = lerpExp(0.03, 1.2, v / 100); ease(dl.delayTime, t, 0.08); ease(dr.delayTime, t, 0.08); return `${Math.round(t * 1000)} ms`; },
      "delay-fb": (v) => { const g = (v / 100) * 0.92; ease(fbL.gain, g); ease(fbR.gain, g); return `${v}%`; },
      "delay-tone": (v) => { const f = lerpExp(900, 16000, v / 100); ease(A.lp.frequency, f); ease(B.lp.frequency, f); return f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} k`; },
      "delay-mix": (v) => { const m = v / 100; ease(dDry.gain, Math.cos((m * Math.PI) / 2)); ease(dWet.gain, Math.sin((m * Math.PI) / 2)); return `${v}%`; },
    });
  }
  AudioCore.defineType("Delay", initDelay);
}
