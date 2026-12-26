// A small reed-like synth and a metronome, so you can hear how the tune goes.
let ctx = null, out = null; const live = new Set();
export function wake() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.connect(ctx.destination);
    out = ctx.createGain(); out.gain.value = 0.8; out.connect(comp);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
const hz = m => 440 * 2 ** ((m - 69) / 12);
export function reed(midi, delay, dur, { gain = 0.1, cut = 2600, musette = 6 } = {}) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + Math.max(0, delay), g = ctx.createGain(), f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = cut; f.connect(g); g.connect(out);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.025); g.gain.setValueAtTime(gain, t + Math.max(0.03, dur - 0.03)); g.gain.linearRampToValueAtTime(0, t + Math.max(0.06, dur + 0.03));
  const v = { g, o: [-musette, musette].map(c => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(midi); o.detune.value = c; o.connect(f); o.start(t); o.stop(t + dur + 0.1); return o; }) };
  live.add(v); v.o[0].onended = () => { live.delete(v); g.disconnect(); };
}
export function click(delay, strong) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + Math.max(0, delay), o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.value = strong ? 1900 : 1300; o.connect(g); g.connect(out);
  g.gain.setValueAtTime(strong ? 0.4 : 0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06); o.start(t); o.stop(t + 0.08);
}
export function hush() { for (const v of live) { try { v.g.gain.cancelScheduledValues(ctx.currentTime); v.g.gain.setTargetAtTime(0, ctx.currentTime, 0.015); v.o.forEach(o => o.stop(ctx.currentTime + 0.08)); } catch {} } }
