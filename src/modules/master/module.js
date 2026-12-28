// Master: the mix bus (Low, Air, Glue, Width, Drive).
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
  // Master: the mix bus. Low and Air shelves, Glue (a bus compressor: low ratio, slow attack, auto-ish
  // release, so it holds a mix together without squashing it), Width (mid and side), Drive (soft, 4x)
  function initMaster(w, name) {
    const input = ctx.createGain(), out = ctx.createGain();
    const low = ctx.createBiquadFilter(), air = ctx.createBiquadFilter(), glue = ctx.createDynamicsCompressor(), makeup = ctx.createGain();
    low.type = "lowshelf"; low.frequency.value = 110; air.type = "highshelf"; air.frequency.value = 9000;
    glue.ratio.value = 2; glue.attack.value = 0.03; glue.release.value = 0.25; glue.knee.value = 6;
    // width: mid = (L+R)/2, side = (L-R)/2 times the width, back to L = mid+side, R = mid-side
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2), mid = ctx.createGain(), side = ctx.createGain(), sideW = ctx.createGain(), inv = ctx.createGain();
    input.channelCount = 2; input.channelCountMode = "explicit"; input.channelInterpretation = "speakers";
    mid.gain.value = 0.5; inv.gain.value = -1;
    const sL = ctx.createGain(), sR = ctx.createGain(); sL.gain.value = 0.5; sR.gain.value = -0.5;
    const drive = ctx.createWaveShaper(), pre = ctx.createGain(), post = ctx.createGain();
    drive.oversample = "4x";
    input.connect(low).connect(air).connect(glue).connect(makeup).connect(split);
    split.connect(mid, 0); split.connect(mid, 1); split.connect(sL, 0); split.connect(sR, 1);
    sL.connect(side); sR.connect(side); side.connect(sideW);
    mid.connect(merge, 0, 0); mid.connect(merge, 0, 1); sideW.connect(merge, 0, 0); sideW.connect(inv).connect(merge, 0, 1);
    const room = ctx.createGain(); room.gain.value = 1 / 4;
    merge.connect(pre).connect(room).connect(drive).connect(post).connect(out);
    AudioCore.register(name, { in: input, out: AudioCore.safe(ctx, out, "2x") });
    const ease = (prm, v) => prm.setTargetAtTime(v, ctx.currentTime, 0.03);
    // unity slope at zero (tanh(kx)/k): Drive saturates the peaks without raising the level
    const curve = (amt) => { const n = 4096, c = new Float32Array(n), k = 1 + amt * 5; for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 4; c[i] = Math.tanh(k * x) / k; } return c; };
    bindKnobs(w, name, {
      "m-low": (v) => { const g = ((v - 50) / 50) * 6; ease(low.gain, g); return `${g > 0 ? "+" : ""}${g.toFixed(1)} dB`; },
      "m-air": (v) => { const g = ((v - 50) / 50) * 6; ease(air.gain, g); return `${g > 0 ? "+" : ""}${g.toFixed(1)} dB`; },
      "m-glue": (v) => { const t = -(v / 100) * 22; glue.threshold.setTargetAtTime(t, ctx.currentTime, 0.05); ease(makeup.gain, Math.pow(10, -Math.max(0, 0.3 * -t - 0.85) / 20)); return `${v}%`; }, // the compressor's own make-up gain (measured: 0.3 dB per dB of threshold, less 0.85 for the knee) taken back: Glue only turns peaks down
      "m-width": (v) => { const wv = v / 50; ease(sideW.gain, wv); return `${Math.round(wv * 100)}%`; },
      "m-drive": (v) => { const a = v / 100; drive.curve = curve(a); ease(pre.gain, 1 + a * 1.5); ease(post.gain, 1 / (1 + a * 1.5)); return `${v}%`; },
    });
  }
  AudioCore.defineType("Master", initMaster);
}
