// audio.js — every sound is synthesized with WebAudio: no audio files,
// no network. The engine is two detuned oscillators pitched by speed, the
// skid is filtered noise, and the countdown and finish are plain beeps.
// AudioContext is created lazily on the first user gesture (browsers block
// it before then) and every call is a no-op until it exists.

export function makeAudio() {
  let ctx = null;
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineGain = null;
  let skidSrc = null;
  let skidGain = null;
  let skidFilter = null;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
    } catch {
      return false;
    }
    // Engine: a sawtooth plus a square an octave down, through a low-pass.
    engineOsc1 = ctx.createOscillator();
    engineOsc1.type = 'sawtooth';
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc1.connect(filter);
    engineOsc2.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(ctx.destination);
    engineOsc1.start();
    engineOsc2.start();
    // Skid: looped white noise through a band-pass, silent until a drift.
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    skidSrc = ctx.createBufferSource();
    skidSrc.buffer = buf;
    skidSrc.loop = true;
    skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 1400;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSrc.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(ctx.destination);
    skidSrc.start();
    return true;
  }

  function beep(freq, when, dur, vol) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, ctx.currentTime + when);
    gain.gain.linearRampToValueAtTime(vol, ctx.currentTime + when + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + when + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + when);
    osc.stop(ctx.currentTime + when + dur + 0.05);
  }

  return {
    // Call from any user gesture (click / keydown) to unlock audio.
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    // Per-frame engine + skid levels from the player's car.
    update(speed, topSpeed, drifting, racing) {
      if (!ctx || ctx.state !== 'running') return;
      const ratio = Math.max(0, Math.min(1, speed / topSpeed));
      const base = 55 + ratio * 165;
      engineOsc1.frequency.setTargetAtTime(base, ctx.currentTime, 0.05);
      engineOsc2.frequency.setTargetAtTime(base * 0.5, ctx.currentTime, 0.05);
      engineGain.gain.setTargetAtTime(racing ? 0.05 + ratio * 0.05 : 0, ctx.currentTime, 0.08);
      skidGain.gain.setTargetAtTime(drifting && racing ? 0.09 : 0, ctx.currentTime, 0.05);
    },
    countdown() {
      if (!ensure()) return;
      beep(440, 0, 0.16, 0.22);
      beep(440, 0.5, 0.16, 0.22);
      beep(440, 1.0, 0.16, 0.22);
      beep(880, 1.5, 0.4, 0.28);
    },
    lap() {
      if (!ctx) return;
      beep(660, 0, 0.12, 0.18);
      beep(990, 0.12, 0.2, 0.18);
    },
    finish() {
      if (!ctx) return;
      beep(523, 0, 0.18, 0.22);
      beep(659, 0.18, 0.18, 0.22);
      beep(784, 0.36, 0.18, 0.22);
      beep(1047, 0.54, 0.45, 0.26);
    },
  };
}
