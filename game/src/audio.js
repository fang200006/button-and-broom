// Generated rink sounds: stone clack, broom swish and a soft release hum.
// Everything is synthesised with WebAudio, so the game ships no audio files
// and makes no network requests. Sound starts on the first user gesture.

let context = null;
let muted = false;

export function ensureAudio() {
  if (!context) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioCtor) context = new AudioCtor();
  }
  if (context && context.state === 'suspended') context.resume();
  return context;
}

export function toggleMute() {
  muted = !muted;
  return muted;
}

export function isMuted() {
  return muted;
}

function tone(freq, seconds, gainValue, type = 'sine') {
  if (!context || muted) return;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(gainValue, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + seconds);
  osc.connect(gain).connect(context.destination);
  osc.start();
  osc.stop(context.currentTime + seconds);
}

function noise(seconds, gainValue, filterFreq) {
  if (!context || muted) return;
  const length = Math.floor(context.sampleRate * seconds);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = filterFreq;
  const gain = context.createGain();
  gain.gain.value = gainValue;
  source.connect(filter).connect(gain).connect(context.destination);
  source.start();
}

export function playRelease(power = 0.5) {
  // Pitch and whoosh scale with the weight, timed to the release frame.
  tone(150 + power * 90, 0.18, 0.05, 'triangle');
  noise(0.22 + power * 0.18, 0.025 + power * 0.04, 700 + power * 900);
}

export function playClack(strength = 1) {
  // Granite ring: a bright partial plus a body thock, both scaled by
  // the same impact strength that drives shake and squash.
  tone(1450 + strength * 500, 0.07, 0.08 * strength, 'square');
  tone(320, 0.09, 0.06 * strength, 'sine');
  noise(0.06, 0.1 * strength, 3200);
}

export function playSweep(intensity = 0.5) {
  noise(0.16, 0.02 + 0.07 * intensity, 1300 + 1400 * intensity);
}

export function playClick() {
  tone(880, 0.06, 0.04, 'triangle');
}

export function playCheer() {
  [523, 659, 784, 1047].forEach((freq, i) => {
    setTimeout(() => tone(freq, 0.28, 0.055, 'triangle'), i * 110);
  });
  noise(0.7, 0.03, 2400);
}

export function playScore(good) {
  tone(good ? 660 : 330, 0.22, 0.06, 'triangle');
  setTimeout(() => tone(good ? 880 : 262, 0.3, 0.06, 'triangle'), 140);
}
