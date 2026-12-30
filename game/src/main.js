// Button & Broom — a complete curling match in perspective.
// Four ends, six stones a side, hammer to the team that did not score.
// Solo against the rival skip (three difficulties) or two players sharing
// the sheet. Drag back and release to throw, wiggle the mouse to sweep,
// V cycles chase / house / top-down cameras. This module owns the match
// state machine; physics, the rival, drawing, camera, input and sound
// each live in their own file.

import { ENDS_IN_MATCH, PHYSICS, SHEET, STONES_PER_END, VIEW, clamp } from './config.js';
import {
  anyMoving,
  applyHogRule,
  makeStone,
  previewPath,
  scoreEnd,
  speedOf,
  stepStones,
} from './physics.js';
import { chooseRivalShot } from './ai.js';
import { drawGame, getButtons, teamName, weightName } from './render.js';
import { cameraPush, cameraShake, cycleView, houseScale, makeCamera, updateCamera, VIEW_NAMES } from './camera.js';
import {
  addTween, damp, easeInOutCubic, easeOutBack, easeOutCubic, makeRoller,
  makeTweens, updateRoller, updateTweens,
} from './anim.js';
import { attachInput } from './input.js';
import {
  ensureAudio,
  playCheer,
  playClack,
  playClick,
  playRelease,
  playScore,
  playSweep,
  toggleMute,
} from './audio.js';
import { applyShotScene } from './shots.js';
import { crowdSideAt, makeCrowd, reactCrowd, updateCrowd } from './crowd.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW.width;
canvas.height = VIEW.height;
// Top layer: particles and UI above the WebGL stones; takes the input.
const uiCanvas = document.getElementById('ui');
const uiCtx = uiCanvas.getContext('2d');
uiCanvas.width = VIEW.width;
uiCanvas.height = VIEW.height;
const statusEl = document.getElementById('status');

const state = {
  time: 0,
  phase: 'menu',
  mode: '1p',
  difficulty: 'club',
  paused: false,
  stones: [],
  scores: [Array(ENDS_IN_MATCH).fill(null), Array(ENDS_IN_MATCH).fill(null)],
  totals: [0, 0],
  end: 1,
  hammer: 0,
  turn: 0,
  thrownCount: [0, 0],
  aimAngle: 0,
  aimNudge: 0,
  spin: 1,
  charge: 0,
  chargeDir: 1,
  dragging: false,
  dragStart: null,
  dragMoved: false,
  mouse: { x: VIEW.width / 2, y: 380 },
  mouseDown: false,
  mouseVel: 0,
  lastMouse: null,
  sweeping: false,
  sweepPower: 0,
  brushMarks: [],
  particles: [],
  activeId: -1,
  preview: null,
  countingIds: new Set(),
  headline: 'BUTTON & BROOM',
  subline: 'Pick a difficulty and mode, then start the match',
  bannerText: '',
  showHelp: false,
  phaseTimer: 0,
  // --- animation state (see anim.js) ---
  tweens: makeTweens(),
  rollers: [makeRoller(0), makeRoller(0)],
  uiAge: { menu: 0, help: 0, pause: 0, banner: 9, headline: 9, gameOver: 0 },
  fade: 0,
  chargeDisplay: 0,
  sweepDisplay: 0,
  spinDisplay: 1,
  broom: { x: VIEW.width / 2, y: 500, angle: -0.5, phase: 0 },
  rings: [],
  crowd: makeCrowd(),
  aiShot: null,
  aiAimT: 0,
  buttonPress: { id: null, t: 9 },
  lastClackAt: 0,
  sweepSoundAt: 0,
  camera: makeCamera(),
  get deliveryStone() {
    const stone = makeStone(this.turn, SHEET.hackX, SHEET.houseY);
    stone.spin = this.spin;
    stone.rotation = this.spin * 0.6;
    return stone;
  },
};

function announce(text) {
  if (statusEl) statusEl.textContent = text;
}

function setHeadline(headline, subline) {
  if (headline !== state.headline) state.uiAge.headline = 0;
  state.headline = headline;
  state.subline = subline;
  announce(`${headline}. ${subline}`);
}

function stonesLeft(team) {
  return STONES_PER_END - state.thrownCount[team];
}

function isHumanTurn() {
  return state.mode === '2p' || state.turn === 0;
}

function refreshCounting() {
  const result = scoreEnd(state.stones);
  const mine = state.stones
    .filter((s) => !s.removed && s.team === result.team)
    .sort(
      (a, b) =>
        Math.hypot(a.x - SHEET.houseX, a.y - SHEET.houseY) -
        Math.hypot(b.x - SHEET.houseX, b.y - SHEET.houseY),
    )
    .slice(0, result.points);
  state.countingIds = new Set(mine.map((s) => s.id));
  return result;
}

function startEnd() {
  state.fade = Math.max(state.fade, 0.45);
  state.stones = [];
  state.thrownCount = [0, 0];
  state.countingIds = new Set();
  state.brushMarks = [];
  state.particles = [];
  state.turn = 1 - state.hammer;
  beginTurn();
}

function beginTurn() {
  refreshCounting();
  if (stonesLeft(0) === 0 && stonesLeft(1) === 0) {
    finishEnd();
    return;
  }
  state.charge = 0;
  state.dragging = false;
  if (isHumanTurn()) {
    state.phase = 'aim';
    const last = stonesLeft(state.turn) === 1;
    const hammerNote = state.hammer === state.turn && last ? ' — last stone, hammer in hand' : '';
    const who = state.mode === '2p' ? `${teamName(state, state.turn)} TO THROW` : 'YOUR STONE';
    setHeadline(
      `END ${state.end} · ${who}${hammerNote}`,
      'Drag back & release to throw · Q/E or wheel for curl · V for camera',
    );
  } else {
    state.phase = 'aiWait';
    state.phaseTimer = 1.9;
    state.aiAimT = 0;
    state.aiShot = chooseRivalShot(
      state.stones, 1, stonesLeft(1), Math.random, state.difficulty,
    );
    state.spin = state.aiShot.spin;
    setHeadline(`END ${state.end} · RIVAL TO THROW`, 'The rival skip is reading the house…');
  }
}

function throwStone(team, angle, power, spin) {
  const stone = makeStone(team, SHEET.hackX, SHEET.houseY);
  stone.vx = Math.cos(angle) * power;
  stone.vy = Math.sin(angle) * power;
  stone.spin = spin;
  stone.rotation = spin * 0.6;
  state.stones.push(stone);
  state.thrownCount[team] += 1;
  state.activeId = stone.id;
  state.phase = 'sliding';
  state.sweeping = false;
  state.sweepPower = 0;
  state.dragging = false;
  playRelease(clamp((power - PHYSICS.minPower) / (PHYSICS.maxPower - PHYSICS.minPower), 0, 1));
  reactCrowd(state, 'release', { side: team });
  cameraPush(state.camera);
  stone.squash = 0.35;
  stone.squashAngle = angle;
  stone.spinVel = spin * 1.4;
  spawnParticles(stone.x - 12, stone.y, 16, '#ffffff', 62, 20, 'mist');
  spawnParticles(stone.x - 16, stone.y, 12, '#eaf4fb', 95, 60, 'ice', angle + Math.PI);
  spawnRing(stone.x, stone.y, 'rgba(255,255,255,0.8)', 130);
  // Speed lines trailing the delivery.
  for (let i = 0; i < 10; i++) {
    state.particles.push({
      x: stone.x - Math.cos(angle) * (14 + i * 7),
      y: stone.y - Math.sin(angle) * (14 + i * 7) + (Math.random() - 0.5) * 26,
      z: 8 + Math.random() * 14,
      vx: -Math.cos(angle) * 60, vy: -Math.sin(angle) * 60, vz: 0,
      life: 0.32, maxLife: 0.32, size: 1.6, colour: '#ffffff', grav: 0,
      kind: 'streak', angle,
    });
  }
  if (isHumanTurn()) {
    setHeadline(
      `${weightName(state.charge)} WEIGHT — STONE AWAY!`,
      'Hold the mouse and wiggle fast to sweep it home',
    );
  } else {
    setHeadline('RIVAL STONE AWAY', 'Watch the line — no sweeping theirs');
  }
}

function settleShot() {
  const hogged = applyHogRule(state.stones, state.activeId);
  state.sweeping = false;
  state.sweepPower = 0;
  const result = refreshCounting();
  if (hogged) {
    reactCrowd(state, 'sigh', { side: state.turn });
    setHeadline('HOGGED OUT', 'It never crossed the hog line, so the stone comes off');
    state.phase = 'pause';
    state.phaseTimer = 1.15;
    return;
  }
  if (result.team !== -1) {
    reactCrowd(state, 'cheer', { side: result.team });
    const who = state.mode === '2p' || result.team === 1
      ? `${teamName(state, result.team)} IS COUNTING ${result.points}`
      : `YOU ARE COUNTING ${result.points}`;
    setHeadline(who, 'Gold rings mark the stones that score right now');
  } else {
    setHeadline('HOUSE IS EMPTY', 'First one in sets the pace');
  }
  state.phase = 'pause';
  state.phaseTimer = 0.9;
}

function finishEnd() {
  const result = refreshCounting();
  state.scores[0][state.end - 1] = result.team === 0 ? result.points : 0;
  state.scores[1][state.end - 1] = result.team === 1 ? result.points : 0;
  state.totals[0] += state.scores[0][state.end - 1];
  state.totals[1] += state.scores[1][state.end - 1];
  state.rollers[0].target = state.totals[0];
  state.rollers[1].target = state.totals[1];
  state.uiAge.banner = 0;
  state.uiAge.gameOver = 0;
  if (result.team !== -1) state.hammer = 1 - result.team;
  const humanScored = state.mode === '2p' || result.team === 0;
  playScore(humanScored && result.team !== -1);
  if (result.team !== -1 && humanScored) playCheer();
  // Confetti over the house for the scoring team.
  if (result.team !== -1) {
    const colours = ['#f5b921', '#ffffff', result.team === 0 ? '#ff8b96' : '#8dbcff'];
    for (let i = 0; i < 90; i++) {
      state.particles.push({
        x: SHEET.houseX + (Math.random() - 0.5) * 260,
        y: SHEET.houseY + (Math.random() - 0.5) * 260,
        z: 60 + Math.random() * 130,
        vx: (Math.random() - 0.5) * 40,
        vy: (Math.random() - 0.5) * 40,
        vz: -26 - Math.random() * 30,
        life: 1.6 + Math.random(),
        maxLife: 2.4,
        size: 2.4 + Math.random() * 2.6,
        colour: colours[i % colours.length],
        grav: 12,
        kind: 'confetti',
        rot: Math.random() * Math.PI * 2,
        rotVel: (Math.random() - 0.5) * 9,
        flutter: Math.random() * Math.PI * 2,
      });
    }
  }
  if (result.team !== -1) reactCrowd(state, 'score', { side: result.team });
  else reactCrowd(state, 'sigh', { side: state.hammer });
  const who = result.team === -1
    ? 'BLANK END'
    : `${teamName(state, result.team)} SCORE${state.mode === '1p' && result.team === 0 ? '' : 'S'} ${result.points}`;
  state.bannerText = who;
  if (state.end >= ENDS_IN_MATCH) {
    state.phase = 'gameOver';
    setHeadline('MATCH COMPLETE', 'Press R or click for the menu');
    return;
  }
  state.phase = 'endScore';
  state.phaseTimer = 3.4;
  setHeadline(
    `END ${state.end} · ${who}`,
    `Hammer to ${teamName(state, state.hammer)} next end · click to continue`,
  );
}

function restartMatch() {
  state.fade = Math.max(state.fade, 0.5);
  state.rollers = [makeRoller(0), makeRoller(0)];
  state.scores = [Array(ENDS_IN_MATCH).fill(null), Array(ENDS_IN_MATCH).fill(null)];
  state.totals = [0, 0];
  state.end = 1;
  state.hammer = 0;
  state.paused = false;
  startEnd();
}

function toMenu() {
  state.fade = Math.max(state.fade, 0.4);
  state.uiAge.menu = 0;
  state.phase = 'menu';
  state.paused = false;
  state.stones = [];
  setHeadline('BUTTON & BROOM', 'Pick a difficulty and mode, then start the match');
}

// Particle pool: dead grains are recycled instead of allocating new
// objects every frame of a hard sweep.
const particlePool = [];

function spawnParticles(x, y, count, colour, spread = 90, lift = 70, kind = 'ice', dir = null) {
  for (let i = 0; i < count; i++) {
    // Directional bursts (collisions, sweeping) fan out around `dir`;
    // undirected ones spray in a full circle. Speeds and sizes follow
    // a skewed distribution — many fine grains, a few heavy chips —
    // the way real ice spray breaks up.
    const a = dir === null
      ? Math.random() * Math.PI * 2
      : dir + (Math.random() - 0.5) * 1.9;
    const v = (0.12 + Math.pow(Math.random(), 1.7) * 0.95) * spread;
    const p = particlePool.pop() ?? {};
    Object.assign(p, {
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      z: 2 + Math.pow(Math.random(), 1.6) * 12,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      vz: Math.pow(Math.random(), 1.4) * lift,
      life: 0.5 + Math.random() * 0.75,
      maxLife: 1.25,
      size: kind === 'mist'
        ? 6 + Math.random() * 9
        : kind === 'shard'
          ? 1.8 + Math.pow(Math.random(), 2) * 3.4
          : 0.7 + Math.pow(Math.random(), 2.4) * 2.6,
      colour,
      grav: kind === 'mist' ? -10 : 300,
      kind,
      rot: Math.random() * Math.PI * 2,
      rotVel: (Math.random() - 0.5) * 16,
      seed: Math.random() * 100,
      bounces: 0,
    });
    state.particles.push(p);
  }
  if (state.particles.length > 560) {
    const dropped = state.particles.splice(0, state.particles.length - 560);
    for (const p of dropped) if (particlePool.length < 400) particlePool.push(p);
  }
}

// Expanding shockwave ring on the ice (release, hard collisions).
function spawnRing(x, y, colour, speed = 180) {
  state.rings.push({ x, y, r: 12, speed, life: 0.55, maxLife: 0.55, colour });
  if (state.rings.length > 24) state.rings.shift();
}

function updateParticles(dt) {
  const alive = [];
  for (const p of state.particles) {
    p.life -= dt;
    if (p.life <= 0) {
      if (particlePool.length < 400) particlePool.push(p);
      continue;
    }
    // Air drag so spray decelerates instead of flying in straight
    // lines forever; mist barely drags and keeps drifting.
    const drag = Math.exp(-dt * (p.kind === 'confetti' ? 1.6 : p.kind === 'mist' ? 0.7 : 1.9));
    p.vx *= drag;
    p.vy *= drag;
    if (p.kind === 'confetti') {
      p.flutter = (p.flutter ?? 0) + dt * 6;
      p.x += Math.sin(p.flutter) * 34 * dt;
    }
    if (p.kind === 'shard' || p.kind === 'ice') {
      p.rot = (p.rot ?? 0) + (p.rotVel ?? 0) * dt;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const prevZ = p.z ?? 0;
    p.z = prevZ + (p.vz ?? 0) * dt;
    p.vz = (p.vz ?? 0) - (p.grav ?? 300) * dt;
    if (p.kind === 'confetti') p.vz = Math.max(p.vz, -42); // terminal flutter
    if (p.kind === 'mist') {
      // Fog hugs the ice, billowing outward and slowly lifting.
      p.z = Math.max(1.5, Math.min(p.z, 16));
      p.vz = Math.min(p.vz, 7);
    } else if (p.z <= 0) {
      p.z = 0;
      if (p.vz < -55 && (p.bounces ?? 0) < 2 && p.kind !== 'confetti') {
        // Grains bounce off the pebble and skitter, losing energy.
        p.vz = -p.vz * (0.28 + Math.random() * 0.18);
        p.vx *= 0.72;
        p.vy *= 0.72;
        p.rotVel = (p.rotVel ?? 0) * 0.6;
        p.bounces = (p.bounces ?? 0) + 1;
      } else {
        p.vz = 0;
        // Landed: slide out under ice friction, then settle.
        const slide = Math.exp(-dt * 6.5);
        p.vx *= slide;
        p.vy *= slide;
        p.rotVel = (p.rotVel ?? 0) * Math.exp(-dt * 5);
      }
    }
    alive.push(p);
  }
  state.particles = alive;
  for (const ring of state.rings) {
    ring.life -= dt;
    ring.r += ring.speed * dt;
    ring.speed *= Math.exp(-dt * 3.2);
  }
  state.rings = state.rings.filter((ring) => ring.life > 0);
}

// UI-side animation that runs even while paused or in help: panel ages,
// rolling totals, meter smoothing, broom follow, transition fade.
function updateFx(dt) {
  updateTweens(state.tweens, dt);
  for (const key of Object.keys(state.uiAge)) state.uiAge[key] += dt;
  state.fade = Math.max(0, state.fade - dt * 1.5);
  updateRoller(state.rollers[0], dt);
  updateRoller(state.rollers[1], dt);
  state.chargeDisplay = damp(state.chargeDisplay, state.charge, 14, dt);
  state.sweepDisplay = damp(state.sweepDisplay, state.sweepPower, 10, dt);
  state.spinDisplay = damp(state.spinDisplay, state.spin, 12, dt);
  state.buttonPress.t += dt;
  // The broom chases the mouse with lag and swings on its own phase,
  // faster and wider the harder the sweep.
  const broom = state.broom;
  broom.x = damp(broom.x, state.mouse.x, 16, dt);
  broom.y = damp(broom.y, state.mouse.y, 16, dt);
  broom.phase += dt * (state.sweeping ? 9 + state.sweepPower * 15 : 2.2);
  const swing = state.sweeping ? 0.34 + state.sweepPower * 0.3 : 0.05;
  broom.angle = damp(broom.angle, -0.5 + Math.sin(broom.phase) * swing, 18, dt);
}

function aimFromMouse() {
  // Turn the mouse position into a lateral target at the house, whatever
  // camera is active, then aim the delivery at it.
  const cam = state.camera;
  let targetY;
  if (cam.tilt > 0.5) {
    targetY = SHEET.houseY + (state.mouse.x - VIEW.width / 2) / houseScale(cam);
  } else {
    targetY = state.mouse.y;
  }
  const base = Math.atan2(
    clamp(targetY, SHEET.top, SHEET.bottom) - SHEET.houseY,
    SHEET.houseX - SHEET.hackX,
  );
  return clamp(base, -0.24, 0.24) + state.aimNudge;
}

function update(dt) {
  state.time += dt;
  updateCrowd(state, dt);
  for (const mark of state.brushMarks) mark.life -= dt * 1.15;
  state.brushMarks = state.brushMarks.filter((m) => m.life > 0);
  updateParticles(dt);
  state.mouseVel *= Math.exp(-dt * 7);

  // Camera follows the sliding stone in chase view, else frames the hack.
  const active = state.stones.find((s) => s.id === state.activeId);
  const focusX = state.phase === 'sliding' && active ? active.x : SHEET.hackX;
  // Tighten the dolly while a stone runs, relax it while aiming.
  updateCamera(state.camera, dt, focusX, state.phase === 'sliding' ? 1.35 : 0.8);

  if (state.phase === 'aim' || state.phase === 'charging') {
    if (!state.dragging) state.aimAngle = aimFromMouse();
    if (state.phase === 'charging' && !state.dragging) {
      state.charge += state.chargeDir * dt * 0.85;
      if (state.charge >= 1) {
        state.charge = 1;
        state.chargeDir = -1;
      } else if (state.charge <= 0) {
        state.charge = 0;
        state.chargeDir = 1;
      }
    }
    const power = PHYSICS.minPower + state.charge * (PHYSICS.maxPower - PHYSICS.minPower);
    state.preview = previewPath(
      state.stones, state.turn, state.aimAngle, Math.max(power, 282), state.spin,
    );
  }

  if (state.phase === 'sliding') {
    const humanStone = active && (state.mode === '2p' || active.team === 0);
    const wantsSweep = humanStone && (state.mouseDown || input.keys.has('s'));
    if (wantsSweep && speedOf(active) > 20) {
      // Sweep strength comes from how fast the mouse is being wiggled;
      // holding S gives a steady medium sweep.
      const wiggle = clamp(state.mouseVel / 2600, 0, 1);
      const target = input.keys.has('s') && !state.mouseDown
        ? 0.55
        : clamp(0.18 + wiggle, 0, 1);
      state.sweepPower += (target - state.sweepPower) * Math.min(1, dt * 9);
    } else {
      state.sweepPower *= Math.exp(-dt * 6);
    }
    state.sweeping = Boolean(wantsSweep && speedOf(active) > 20 && state.sweepPower > 0.08);

    if (state.sweeping) {
      const speed = speedOf(active);
      const ahead = {
        x: active.x + (active.vx / speed) * 48,
        y: active.y + (active.vy / speed) * 48,
      };
      const sweepSwing = Math.sin(state.broom.phase) * (10 + state.sweepPower * 16);
      state.brushMarks.push({
        x1: ahead.x - 22,
        y1: ahead.y - 12 + sweepSwing,
        x2: ahead.x + 22,
        y2: ahead.y + 12 + sweepSwing,
        life: 1,
        power: state.sweepPower,
      });
      if (state.brushMarks.length > 70) state.brushMarks.shift();
      // Ice spray kicked up by the broom, denser the harder the sweep.
      if (Math.random() < state.sweepPower * 0.95) {
        // Spray kicks sideways off the broom head, alternating with the
        // swing: fine grains, the odd tumbling chip, and low ice fog
        // the stone's own airflow shoves ahead of it.
        const side = Math.cos(state.broom.phase) > 0 ? 1 : -1;
        const sprayDir = Math.atan2(active.vy, active.vx) + side * 1.25;
        spawnParticles(ahead.x, ahead.y, 3, '#ffffff', 105, 78, 'ice', sprayDir);
        if (Math.random() < 0.4) {
          spawnParticles(ahead.x, ahead.y, 1, '#eaf4fb', 80, 95, 'shard', sprayDir);
        }
        if (Math.random() < 0.18) {
          spawnParticles(
            active.x + (active.vx / speed) * 26, active.y + (active.vy / speed) * 26,
            1, '#ffffff', 34, 12, 'mist', Math.atan2(active.vy, active.vx),
          );
        }
      }
      if (state.time - state.sweepSoundAt > 0.24 - state.sweepPower * 0.1) {
        playSweep(state.sweepPower);
        state.sweepSoundAt = state.time;
      }
    }

    const events = [];
    const steps = 3;
    for (let i = 0; i < steps; i++) {
      stepStones(state.stones, dt / steps, state.sweeping ? state.sweepPower : 0, state.activeId, events);
    }
    for (const stone of state.stones) {
      const speed = speedOf(stone);
      // Handle rotation: curl spin while sliding plus whatever spin a
      // collision wound into it, both easing out as it slows.
      stone.spinVel = damp(stone.spinVel ?? 0, 0, 1.1, dt);
      stone.rotation = (stone.rotation ?? 0) +
        (speed * 0.012 * (stone.spin || 0.2) + (stone.spinVel ?? 0)) * dt;
      // Impact dent springs back; stopping triggers the settle sink.
      stone.squash = damp(stone.squash ?? 0, 0, 9, dt);
      const moving = speed > 6;
      if (stone.wasMoving && !moving && !stone.removed) stone.settle = 1;
      stone.wasMoving = moving;
      stone.settle = damp(stone.settle ?? 0, 0, 5.5, dt);
    }
    for (const event of events) {
      const dir = Math.atan2(event.ny ?? 0, event.nx ?? 1);
      spawnParticles(event.x, event.y, Math.round(10 + event.strength * 24), '#eaf4fb', 165, 135, 'ice', dir);
      spawnParticles(event.x, event.y, Math.round(3 + event.strength * 9), '#dff0fc', 130, 150, 'shard', dir);
      spawnParticles(event.x, event.y, Math.round(2 + event.strength * 5), '#ffffff', 46, 26, 'mist', dir);
      spawnParticles(event.x, event.y, Math.round(4 + event.strength * 10), '#f5b921', 190, 90, 'spark', dir);
      if (event.strength > 0.45) {
        spawnRing(event.x, event.y, 'rgba(245,185,33,0.85)', 150 + event.strength * 160);
      }
      cameraShake(state.camera, event.strength);
      if (event.strength > 0.3) {
        const activeStone = state.stones.find((st) => st.id === state.activeId);
        reactCrowd(state, 'hit', {
          side: activeStone ? activeStone.team : state.turn,
          strength: event.strength,
        });
      }
      if (state.time - state.lastClackAt > 0.09) {
        playClack(event.strength);
        state.lastClackAt = state.time;
      }
    }
    if (!anyMoving(state.stones)) settleShot();
  }

  if (state.phase === 'aiWait') {
    state.phaseTimer -= dt;
    state.aiAimT = clamp(1 - state.phaseTimer / 1.9, 0, 1);
    const shot = state.aiShot;
    if (shot) {
      // The rival visibly settles onto the line: the aim preview sweeps
      // in with an ease, wobbles a touch, then the weight charges.
      const settle = easeOutCubic(clamp(state.aiAimT / 0.72, 0, 1));
      const wobble = Math.sin(state.time * 7) * 0.006 * (1 - settle);
      state.aimAngle = shot.angle * settle + wobble;
      const chargeT = easeInOutCubic(clamp((state.aiAimT - 0.55) / 0.4, 0, 1));
      state.charge = chargeT * clamp(
        (shot.power - PHYSICS.minPower) / (PHYSICS.maxPower - PHYSICS.minPower), 0, 1,
      );
      const power = PHYSICS.minPower + state.charge * (PHYSICS.maxPower - PHYSICS.minPower);
      state.preview = previewPath(state.stones, 1, state.aimAngle, Math.max(power, 282), shot.spin);
    }
    if (state.phaseTimer <= 0 && shot) {
      throwStone(1, shot.angle, shot.power, shot.spin);
      state.aiShot = null;
    }
  }

  if (state.phase === 'pause' || state.phase === 'endScore') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) advance();
  }
}

function advance() {
  if (state.phase === 'endScore') {
    state.end += 1;
    startEnd();
    return;
  }
  let next = 1 - state.turn;
  if (stonesLeft(next) === 0) next = state.turn;
  state.turn = next;
  beginTurn();
}

function handleButton(id) {
  playClick();
  state.buttonPress = { id, t: 0 };
  if (id.startsWith('diff:')) {
    state.difficulty = id.slice(5);
    return true;
  }
  if (id.startsWith('mode:')) {
    state.mode = id.slice(5);
    return true;
  }
  switch (id) {
    case 'start':
      restartMatch();
      return true;
    case 'view': {
      const mode = cycleView(state.camera);
      setHeadline(`📷 ${VIEW_NAMES[mode]}`, state.subline);
      return true;
    }
    case 'mode':
      state.mode = state.mode === '2p' ? '1p' : '2p';
      restartMatch();
      return true;
    case 'difficulty': {
      const order = ['rookie', 'club', 'pro'];
      state.difficulty = order[(order.indexOf(state.difficulty) + 1) % order.length];
      setHeadline(`🎯 RIVAL: ${state.difficulty.toUpperCase()}`, state.subline);
      return true;
    }
    case 'pause':
      state.paused = !state.paused;
      state.uiAge.pause = 0;
      return true;
    case 'help':
      state.showHelp = !state.showHelp;
      state.uiAge.help = 0;
      return true;
    case 'mute': {
      const nowMuted = toggleMute();
      setHeadline(nowMuted ? 'SOUND OFF' : 'SOUND ON', state.subline);
      return true;
    }
    case 'restart':
      toMenu();
      return true;
    default:
      return false;
  }
}

const input = attachInput(uiCanvas, {
  onMove(pos) {
    if (state.lastMouse) {
      const dist = Math.hypot(pos.x - state.lastMouse.x, pos.y - state.lastMouse.y);
      state.mouseVel = Math.max(state.mouseVel, dist * 60);
    }
    state.lastMouse = pos;
    state.mouse = pos;
    if (state.dragging && state.dragStart) {
      const dx = pos.x - state.dragStart.x;
      const dy = pos.y - state.dragStart.y;
      const len = Math.hypot(dx, dy);
      if (len > 26) {
        state.dragMoved = true;
        // Slingshot: pull back for weight, pull sideways for line.
        state.charge = clamp(len / 300, 0, 1);
        state.aimAngle = clamp(
          aimFromMouse() - dy * 0.00045 - dx * 0.00012, -0.28, 0.28,
        ) + state.aimNudge;
      }
    }
  },
  onPress(pos) {
    ensureAudio();
    state.mouse = pos;
    state.lastMouse = pos;
    // Buttons first: they sit above the sheet.
    for (const button of getButtons(state)) {
      if (
        pos.x >= button.x && pos.x <= button.x + button.w &&
        pos.y >= button.y && pos.y <= button.y + button.h
      ) {
        handleButton(button.id);
        return;
      }
    }
    if (state.showHelp) {
      state.showHelp = false;
      return;
    }
    // Clicking a stand gets a cheer and a burst of stickers instead
    // of starting a throw.
    const crowdSide = crowdSideAt(state, pos);
    if (crowdSide >= 0 && state.phase !== 'sliding') {
      ensureAudio();
      reactCrowd(state, 'click', { side: crowdSide, pos });
      return;
    }
    state.mouseDown = true;
    if (state.paused) return;
    if (state.phase === 'aim') {
      state.phase = 'charging';
      state.charge = 0;
      state.chargeDir = 1;
      state.dragging = true;
      state.dragMoved = false;
      state.dragStart = pos;
    } else if (state.phase === 'endScore') {
      state.phaseTimer = 0;
    } else if (state.phase === 'gameOver') {
      toMenu();
    }
  },
  onRelease(pos) {
    state.mouse = pos;
    const wasDown = state.mouseDown;
    state.mouseDown = false;
    if (state.phase === 'charging' && wasDown) {
      const power = PHYSICS.minPower + state.charge * (PHYSICS.maxPower - PHYSICS.minPower);
      throwStone(state.turn, state.aimAngle, power, state.spin);
    }
    state.dragging = false;
    state.dragStart = null;
  },
  onWheel(direction) {
    if (state.phase === 'aim' || state.phase === 'charging') {
      state.spin = clamp(state.spin - direction * 0.25, -1, 1);
    }
  },
  onKey(key, down) {
    ensureAudio();
    if (!down) {
      if (key === ' ' && state.phase === 'charging' && !state.dragging) {
        const power = PHYSICS.minPower + state.charge * (PHYSICS.maxPower - PHYSICS.minPower);
        throwStone(state.turn, state.aimAngle, power, state.spin);
      }
      return;
    }
    if (key === 'q' || key === 'a') state.spin = clamp(state.spin - 0.5, -1, 1);
    if (key === 'e' || key === 'd') state.spin = clamp(state.spin + 0.5, -1, 1);
    if (key === 'arrowup') state.aimNudge = clamp(state.aimNudge - 0.004, -0.05, 0.05);
    if (key === 'arrowdown') state.aimNudge = clamp(state.aimNudge + 0.004, -0.05, 0.05);
    if (key === 'arrowleft' || key === 'arrowright') state.aimNudge = 0;
    if (key === 'v' || key === 'c') handleButton('view');
    if (key === 'h') { state.showHelp = !state.showHelp; state.uiAge.help = 0; }
    if (key === 'p' || key === 'escape') { state.paused = !state.paused; state.uiAge.pause = 0; }
    if (key === 'm') handleButton('mute');
    if (key === 'r') toMenu();
    if (key === '1') state.difficulty = 'rookie';
    if (key === '2') state.difficulty = 'club';
    if (key === '3') state.difficulty = 'pro';
    if (key === 't') state.mode = state.mode === '2p' ? '1p' : '2p';
    if (key === 'enter' && state.phase === 'menu') restartMatch();
    if (key === 'enter' && state.phase === 'endScore') state.phaseTimer = 0;
    if (key === ' ' && state.phase === 'aim' && !state.paused) {
      state.phase = 'charging';
      state.charge = 0;
      state.chargeDir = 1;
      state.dragging = false;
    }
  },
});

// Screenshot scenes render one honest frame and stop; normal play runs.
const shotName = new URLSearchParams(window.location.search).get('shot');
if (shotName) {
  applyShotScene(state, shotName);
  state.time = 12;
  state.rollers = state.totals.map((total) => {
    const roller = makeRoller(total);
    return roller;
  });
  state.chargeDisplay = state.charge;
  state.sweepDisplay = state.sweepPower;
  state.spinDisplay = state.spin;
  state.broom.x = state.mouse.x;
  state.broom.y = state.mouse.y;
  state.uiAge.banner = 0.55;
  state.uiAge.headline = 2;
  state.uiAge.menu = 2;
  if (state.phase === 'aim' || state.phase === 'charging') {
    state.mouse = { x: VIEW.width / 2, y: 380 };
    state.preview = previewPath(state.stones, state.turn, state.aimAngle, 296, state.spin);
  }
  drawGame(ctx, uiCtx, state);
} else if (new URLSearchParams(window.location.search).get('demo')) {
  // Scripted showcase for recording previews: start a match, throw with
  // a drag, sweep hard, collide, score. Deterministic-ish, no input.
  restartMatch();
  state.hammer = 1; // player throws first in the showcase
  state.turn = 0;
  // A rival stone sitting in the house to take out, so the showcase
  // shows a real collision and ice burst.
  const target = makeStone(1, SHEET.houseX - 16, SHEET.houseY + 16);
  target.crossedHog = true;
  state.stones.push(target);
  state.thrownCount[1] = 1;
  state.phase = 'aim';
  setHeadline('END 1 · YOUR STONE', 'Drag back & release to throw · Q/E or wheel for curl · V for camera');
  state.fade = 0;
  let demoT = 0;
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    demoT += dt;
    updateFx(dt);
    update(dt);
    drawGame(ctx, uiCtx, state);
    requestAnimationFrame(frame);
  };
  // Drive the same input handlers a player would.
  const script = [
    [0.25, () => { state.mouse = { x: 180, y: 300 }; }],
    [0.45, () => input.handlers.onPress({ x: 180, y: 300 })],
    [0.7, () => { state.mouse = { x: 700, y: 430 }; }],
    [1.1, () => input.handlers.onPress({ x: 700, y: 430 })],
    [1.5, () => input.handlers.onMove({ x: 690, y: 530 })],
    [2.0, () => input.handlers.onMove({ x: 684, y: 578 })],
    [2.35, () => input.handlers.onRelease({ x: 684, y: 578 })],
  ];
  let scriptAt = 0;
  const driver = setInterval(() => {
    while (scriptAt < script.length && demoT >= script[scriptAt][0]) {
      script[scriptAt][1]();
      scriptAt += 1;
    }
    if (state.phase === 'sliding') {
      // Wiggle-sweep like a player: fast side-to-side mouse motion.
      const wiggle = Math.sin(demoT * 26) * 46;
      state.mouseDown = true;
      input.handlers.onMove({ x: 640 + wiggle, y: 540 });
    }
    if (demoT > 14) clearInterval(driver);
  }, 16);
  requestAnimationFrame(frame);
} else {
  toMenu();
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    updateFx(dt);
    if (!state.showHelp && !state.paused) update(dt);
    else updateCamera(state.camera, dt, SHEET.hackX, 0.8);
    drawGame(ctx, uiCtx, state);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
