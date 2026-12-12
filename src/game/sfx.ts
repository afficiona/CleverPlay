// Sound effects, synthesised with the Web Audio API so no sound files are needed.
// The audio context is made on first use, which is always after a key press, so browsers let it play.

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** A short upward chirp for the character's jump. */
export function playJump() {
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(240, t);
  osc.frequency.exponentialRampToValueAtTime(560, t + 0.12);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.2, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + 0.15);
}

/** A soft falling "wah" for the character's death, the same for every cause. */
export function playDeath() {
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  const osc = c.createOscillator();
  const gain = c.createGain();
  // Slow wobble on the pitch while the tone falls.
  const wobble = c.createOscillator();
  const depth = c.createGain();
  wobble.frequency.value = 9;
  depth.gain.value = 18;
  wobble.connect(depth).connect(osc.frequency);
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(420, t);
  osc.frequency.exponentialRampToValueAtTime(110, t + 0.5);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.2, t + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  wobble.start(t);
  osc.stop(t + 0.58);
  wobble.stop(t + 0.58);
}

/** A soft sliding "shuffle" for an object starting to move. A short band of noise that sweeps up. */
export function playShuffle() {
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  const len = Math.floor(c.sampleRate * 0.14);
  const buffer = c.createBuffer(1, len, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / len);
  const src = c.createBufferSource();
  src.buffer = buffer;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.2;
  band.frequency.setValueAtTime(700, t);
  band.frequency.exponentialRampToValueAtTime(2200, t + 0.14);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.18, t);
  src.connect(band).connect(gain).connect(c.destination);
  src.start(t);
}

/** A short rising arpeggio for clearing the level. */
export function playWin() {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime;
  // Four notes up a major chord, each a little after the last.
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, i) => {
    const t = t0 + i * 0.09;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.2, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + 0.32);
  });
}

/** A quick bright two-note chime for picking up a coin. */
export function playCoin() {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime;
  [988, 1319].forEach((freq, i) => {
    const t = t0 + i * 0.06;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.12, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + 0.16);
  });
}
