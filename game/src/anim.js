// Animation primitives shared by the camera, HUD and effects.
// Everything is frame-rate independent: springs integrate with the real
// delta time, tweens read an eased 0..1 progress, and the small helpers
// (damp, approach) give the same feel at 30, 60 or 120 fps.

import { clamp } from './config.js';

export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);
export const easeOutBack = (t) => {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
// Springy overshoot that settles: banners, score pops, button presses.
export const easeOutElastic = (t) => {
  if (t === 0 || t === 1) return t;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
};
export const easeOutBounce = (t) => {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};

// Exponential smoothing toward a target: the workhorse for meters,
// dials and anything that should chase a value without snapping.
export function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

// A critically-damped spring (no overshoot, fastest smooth arrival).
// Used for the camera so following a stone feels like a dolly, not a
// rubber band. `state` is { value, velocity } and is mutated.
export function springTo(state, target, omega, dt) {
  // Exact integration of the critically damped oscillator, stable for
  // any dt, so a hitching frame cannot make the camera explode.
  const x = state.value - target;
  const decay = Math.exp(-omega * dt);
  const next = (x + (state.velocity + omega * x) * dt) * decay;
  state.velocity = (state.velocity - omega * (state.velocity + omega * x) * dt) * decay;
  state.value = target + next;
  return state.value;
}

export function makeSpring(value) {
  return { value, velocity: 0 };
}

// A tiny tween list: each entry eases a value from `from` to `to` over
// `duration` seconds (after an optional delay) and reports through
// onUpdate; onDone fires once at the end.
export function makeTweens() {
  return [];
}

export function addTween(list, { from = 0, to = 1, duration = 0.5, delay = 0, ease = easeOutCubic, onUpdate, onDone }) {
  const tween = { from, to, duration, delay, ease, onUpdate, onDone, t: 0, done: false };
  list.push(tween);
  return tween;
}

export function updateTweens(list, dt) {
  for (const tween of list) {
    if (tween.done) continue;
    if (tween.delay > 0) {
      tween.delay -= dt;
      continue;
    }
    tween.t += dt;
    const progress = clamp(tween.t / tween.duration, 0, 1);
    const value = tween.from + (tween.to - tween.from) * tween.ease(progress);
    tween.onUpdate?.(value, progress);
    if (progress >= 1) {
      tween.done = true;
      tween.onDone?.();
    }
  }
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].done) list.splice(i, 1);
  }
}

// Rolling number for the scoreboard: eases toward the true total and
// reports a value the renderer can round, so points count up.
export function makeRoller(value = 0) {
  return { value, target: value };
}

export function updateRoller(roller, dt) {
  roller.value = damp(roller.value, roller.target, 4.5, dt);
  if (Math.abs(roller.target - roller.value) < 0.01) roller.value = roller.target;
  return roller.value;
}

// 0..1 progress of an event that started `age` seconds ago.
export function progress(age, duration) {
  return clamp(age / duration, 0, 1);
}
