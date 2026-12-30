// A small perspective camera over the sheet, drawn with plain Canvas.
// World coordinates stay the physics coordinates (x down the sheet toward
// the house, y across it); the camera only decides how they land on screen.
// Three views: chase (behind the delivery, following the sliding stone),
// house (a close-up of the rings) and top (the flat overhead sheet).
//
// Motion is spring-driven: every framing value rides a critically damped
// spring, so following a stone feels like a dolly on rails — fast to
// catch up, soft to arrive, never rubber-banding. On top of that sit
// three small effects: a push-in pulse on release, impact shake that
// decays, and a slow breathing drift in the house close-up.

import { SHEET, VIEW, clamp } from './config.js';
import { makeSpring, springTo } from './anim.js';

export const VIEWS = ['chase', 'house', 'top'];
export const VIEW_NAMES = { chase: 'CHASE CAM', house: 'HOUSE CAM', top: 'TOP DOWN' };

const KEYS = ['tilt', 'camX', 'focal', 'horizon', 'height'];

export function makeCamera() {
  const cam = {
    mode: 'chase',
    tilt: 1,
    camX: SHEET.hackX - 240,
    focal: 1100,
    horizon: 150,
    height: 112,
    springs: {},
    shake: 0,
    shakeX: 0,
    shakeY: 0,
    push: 0,
    ghost: 0,
    time: 0,
  };
  for (const key of KEYS) cam.springs[key] = makeSpring(cam[key]);
  return cam;
}

function syncSprings(cam) {
  for (const key of KEYS) {
    cam.springs[key].value = cam[key];
    cam.springs[key].velocity = 0;
  }
}

// Snap straight to a view (screenshot scenes, first frame).
export function snapCamera(cam, mode, focusX = SHEET.hackX) {
  cam.mode = mode;
  Object.assign(cam, targetFor(mode, focusX, 0));
  cam.shake = 0;
  cam.push = 0;
  cam.ghost = 0;
  syncSprings(cam);
  return cam;
}

function targetFor(mode, focusX, time) {
  if (mode === 'top') {
    return { tilt: 0, camX: SHEET.hackX - 300, focal: 950, horizon: 150, height: 150 };
  }
  if (mode === 'house') {
    // Slow breathing push: the close-up drifts a few units in and out
    // so a still house never feels frozen.
    const breathe = Math.sin(time * 0.55) * 14;
    return {
      tilt: 1,
      camX: SHEET.houseX - 560 + breathe,
      focal: 1050 + Math.sin(time * 0.55) * 18,
      horizon: 150,
      height: 135 + Math.sin(time * 0.4) * 3,
    };
  }
  // Chase: sit behind the stone being delivered or sliding.
  return {
    tilt: 1,
    camX: clamp(focusX - 240, SHEET.hackX - 260, SHEET.houseX - 430),
    focal: 1100,
    horizon: 150,
    height: 112,
  };
}

// Glide toward the current view's framing; focusX is what chase follows.
// `followSpeed` lets the caller soften the chase while aiming (a lazy
// drift) and tighten it while a stone is sliding.
export function updateCamera(cam, dt, focusX, followSpeed = 1) {
  cam.time += dt;
  const target = targetFor(cam.mode, focusX, cam.time);
  if (cam.push > 0) {
    cam.push = Math.max(0, cam.push - dt * 1.6);
    const pulse = Math.sin(cam.push * Math.PI);
    target.focal += pulse * 90;
    target.camX += pulse * 26;
  }
  const omegas = {
    tilt: 2.6,
    camX: 3.1 * followSpeed,
    focal: 2.8,
    horizon: 3.0,
    height: 2.8,
  };
  let travel = 0;
  for (const key of KEYS) {
    const before = cam[key];
    cam[key] = springTo(cam.springs[key], target[key], omegas[key], dt);
    travel += Math.abs(cam[key] - before);
  }
  // Ghosting strength (the renderer draws a translucent after-image)
  // follows how fast the framing is travelling.
  const ghostTarget = clamp(travel * 0.55, 0, 0.5);
  cam.ghost += (ghostTarget - cam.ghost) * (1 - Math.exp(-dt * 7));

  if (cam.shake > 0.01) {
    cam.shake *= Math.exp(-dt * 6.5);
    const t = cam.time * 67;
    cam.shakeX = Math.sin(t * 1.31) * cam.shake * 7;
    cam.shakeY = Math.cos(t * 1.73) * cam.shake * 5;
  } else {
    cam.shake = 0;
    cam.shakeX = 0;
    cam.shakeY = 0;
  }
}

export function cycleView(cam) {
  const next = VIEWS[(VIEWS.indexOf(cam.mode) + 1) % VIEWS.length];
  cam.mode = next;
  cam.ghost = Math.max(cam.ghost, 0.35);
  return next;
}

// Release pulse: a gentle push-in as the stone leaves the hand.
export function cameraPush(cam) {
  cam.push = 1;
}

// Collision shake, scaled by impact strength (0..1).
export function cameraShake(cam, strength) {
  cam.shake = Math.min(1.4, cam.shake + strength * 0.9);
}

// Project a world point (z = height above the ice) to screen space.
export function project(cam, x, y, z = 0) {
  const depth = Math.max(60, x - cam.camX);
  const s = cam.focal / depth;
  const px = VIEW.width / 2 + (y - SHEET.houseY) * s;
  const py = cam.horizon + (cam.height - z) * s;
  const t = cam.tilt;
  return {
    x: x + (px - x) * t + cam.shakeX,
    y: y + (py - y) * t + cam.shakeY,
    s: 1 + (s - 1) * t,
    depth,
  };
}

// Scale at the house, for turning a mouse x into a lateral aim target.
export function houseScale(cam) {
  return project(cam, SHEET.houseX, SHEET.houseY).s;
}
