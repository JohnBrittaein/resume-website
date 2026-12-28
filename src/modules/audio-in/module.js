// Audio In: a microphone or an interface input, with input latency measurement.
if (PB.on) {
  const ctx = AudioCore.ctx(), { lerpExp, bindKnobs, knobs, val, filters, modSources, dspLoad, synced, syncSwitch, fmtT, dryWet, capBase, DIVS, lfoHz, envMs, fmtMs, modView } = PB;
  // Audio In: a microphone or an interface input, with the browser's voice processing off
  function initAudioIn(w, name) {
    const gain = ctx.createGain(), out = ctx.createGain(), ana = ctx.createAnalyser(), td2 = new Float32Array(512);
    ana.fftSize = 512; gain.connect(out); gain.connect(ana);
    // the device's own latency, as the browser reports it (for the performance meter)
    AudioCore.register(name, { out: AudioCore.safe(ctx, out), inLatency: () => { const tr = stream && stream.getAudioTracks()[0], s = tr && tr.getSettings ? tr.getSettings() : {}; return typeof s.latency === "number" ? s.latency : null; } });
    const sel = w.querySelector("[data-pb-ain]"), meter = w.querySelector("[data-pb-ain-meter]");
    let stream = null, src = null, lvl = 0;
    async function devices() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
      const keep = sel.value, list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
      sel.replaceChildren(new Option("Off", ""), new Option("Default input", "default"), ...list.filter((d) => d.deviceId && d.deviceId !== "default").map((d, i) => new Option(d.label || `Input ${i + 1}`, d.deviceId)));
      sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
    }
    async function open(id) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (src) src.disconnect();
      stream = src = null;
      if (!id) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { sel.options[0].textContent = "No audio input here"; sel.value = ""; return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id === "default" ? undefined : { exact: id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
      } catch { sel.value = ""; sel.options[0].textContent = "Input blocked"; return; }
      await AudioCore.wake();
      src = ctx.createMediaStreamSource(stream); src.connect(gain);
      devices();
    }
    sel.addEventListener("pointerdown", devices);
    sel.addEventListener("change", () => open(sel.value));
    // the round trip: a few short clicks out of the speakers, heard back through the input; tape decks can make it up
    const calBtn = w.querySelector("[data-pb-cal]"), latOut = w.querySelector("[data-pb-lat]");
    const showLat = () => { const v = localStorage.getItem("patchbay-latency"); latOut.textContent = v ? `${Math.round(+v)} ms` : ""; };
    showLat();
    calBtn.addEventListener("click", async () => {
      await AudioCore.wake();
      let s = stream, temp = null;
      if (!s) { try { temp = s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch { latOut.textContent = "No input"; return; } }
      calBtn.disabled = true; latOut.textContent = "\u2026";
      try {
        await tapeCapLoad(capBase());
        const SRr = ctx.sampleRate, src2 = ctx.createMediaStreamSource(s), cap = new AudioWorkletNode(ctx, "tape-cap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] }), mute = ctx.createGain();
        mute.gain.value = 0; src2.connect(cap); cap.connect(mute).connect(ctx.destination);
        const chunks = [], t0 = ctx.currentTime + 0.15, f0 = Math.round(t0 * SRr), times = [0.3, 0.8, 1.3].map((d) => t0 + d);
        cap.port.onmessage = (e) => chunks.push(e.data); cap.port.postMessage(f0);
        for (const at of times) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 2000; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.6, at + 0.001); g.gain.setValueAtTime(0.6, at + 0.006); g.gain.linearRampToValueAtTime(0, at + 0.008); o.connect(g).connect(AudioCore.master()); o.start(at); o.stop(at + 0.02); }
        await new Promise((r) => setTimeout(r, (t0 + 1.9 - ctx.currentTime) * 1000));
        cap.port.postMessage(Infinity); await new Promise((r) => setTimeout(r, 120));
        src2.disconnect(); cap.disconnect();
        const n = Math.round(1.9 * SRr), x = new Float32Array(n);
        for (const c of chunks) { const o = c.t - f0; for (let i = 0; i < c.l.length; i++) { const j = o + i; if (j >= 0 && j < n) x[j] = (c.l[i] + c.r[i]) / 2; } }
        let nf = 0; for (let i = 0; i < Math.round(0.25 * SRr); i++) nf = Math.max(nf, Math.abs(x[i]));
        const thr = Math.max(0.01, nf * 4), lats = [];
        for (const at of times) { const s0 = Math.round((at - t0) * SRr); for (let i = s0; i < Math.min(n, s0 + Math.round(0.45 * SRr)); i++) if (Math.abs(x[i]) > thr) { lats.push(((i - s0) / SRr) * 1000); break; } }
        if (lats.length < 2) latOut.textContent = "No click heard";
        else { lats.sort((a, b) => a - b); localStorage.setItem("patchbay-latency", String(lats[Math.floor(lats.length / 2)])); showLat(); }
      } finally { calBtn.disabled = false; if (temp) temp.getTracks().forEach((t) => t.stop()); }
    });
    bindKnobs(w, name, { "ain-gain": (v) => { const g = Math.pow(v / 50, 2); gain.gain.setTargetAtTime(g, ctx.currentTime, 0.02); return g ? `${(20 * Math.log10(g)).toFixed(0)} dB` : "-inf"; } });
    (function draw() {
      requestAnimationFrame(draw);
      if (AudioCore.idle(w) || !meter.clientWidth || AudioCore.resting(meter, !stream && lvl < 0.002)) return;
      ana.getFloatTimeDomainData(td2);
      let pk = 0; for (const x of td2) pk = Math.max(pk, Math.abs(x));
      const lv = Math.max(0, Math.min(1, (20 * Math.log10(pk + 1e-9) + 48) / 48)); lvl = Math.max(lv, lvl * 0.9);
      const [W, H] = AudioCore.fit(meter), segs = 16, g = meter.getContext("2d"), sw = (W - 4) / segs;
      g.fillStyle = "#0c0c10"; g.fillRect(0, 0, W, H);
      for (let k = 0; k < segs; k++) { const on = (k + 1) / segs <= lvl + 0.001, hot = k >= segs - 2; g.fillStyle = on ? (hot ? "#ff3b2f" : "#34d058") : hot ? "rgba(255,59,47,0.14)" : "rgba(52,208,88,0.12)"; g.fillRect(2 + k * sw + 1, 2, sw - 2, H - 4); }
    })();
  }
  AudioCore.defineType("Audio In", initAudioIn);
}
