// Deterministic scenes for screenshots: ?shot=cover|aim|sweep|score puts
// the real game into a real mid-match position and renders it, so the
// screenshots in the entry are honest frames of this code running.

import { SHEET } from './config.js';
import { snapCamera } from './camera.js';
import { makeStone, scoreEnd } from './physics.js';
import { ensureCrowd, reactCrowd } from './crowd.js';

function placed(team, x, y, spin = 0) {
  const stone = makeStone(team, x, y);
  stone.spin = spin;
  stone.crossedHog = true;
  return stone;
}

// A believable house: red counting two, blue biting, guards out front.
function houseScene() {
  return [
    placed(0, SHEET.houseX - 12, SHEET.houseY + 10),
    placed(0, SHEET.houseX + 44, SHEET.houseY - 38),
    placed(1, SHEET.houseX + 8, SHEET.houseY - 66),
    placed(1, SHEET.houseX - 88, SHEET.houseY + 54),
    placed(0, SHEET.houseX - 196, SHEET.houseY - 26),
    placed(1, SHEET.houseX - 238, SHEET.houseY + 44),
    placed(0, SHEET.houseX + 96, SHEET.houseY + 70),
    placed(1, SHEET.houseX - 150, SHEET.houseY - 92),
  ];
}

export function applyShotScene(state, name) {
  state.scores = [[2, 0, null, null], [0, 1, null, null]];
  state.totals = [2, 1];
  state.end = 3;
  state.hammer = 0;
  state.stones = houseScene();
  state.thrownCount = [4, 4];
  state.turn = 0;
  const result = scoreEnd(state.stones);
  state.countingIds = new Set(
    state.stones
      .filter((s) => s.team === result.team)
      .sort(
        (a, b) =>
          Math.hypot(a.x - SHEET.houseX, a.y - SHEET.houseY) -
          Math.hypot(b.x - SHEET.houseX, b.y - SHEET.houseY),
      )
      .slice(0, result.points)
      .map((s) => s.id),
  );

  state.mode = '1p';
  state.difficulty = 'club';
  state.paused = false;
  state.particles = [];
  if (name === 'cover' || name === 'aim') {
    state.phase = name === 'aim' ? 'charging' : 'aim';
    state.charge = name === 'aim' ? 0.62 : 0.34;
    state.aimAngle = -0.01;
    state.spin = 1;
    // Cover shows the chase camera behind the delivery; aim shows the
    // house close-up with the predicted trajectory and rest ring.
    snapCamera(state.camera, name === 'aim' ? 'house' : 'chase', SHEET.hackX);
    state.headline =
      name === 'aim' ? 'CHARGING THE WEIGHT…' : 'END 3 · YOUR STONE — HAMMER IN HAND';
    state.subline = 'Drag back & release to throw · Q/E or wheel for curl · V for camera';
  } else if (name === 'sweep') {
    state.phase = 'sliding';
    const sliding = placed(0, SHEET.houseX - 330, SHEET.houseY - 58, 1);
    sliding.vx = 210;
    sliding.vy = 26;
    sliding.trail = Array.from({ length: 34 }, (_, i) => ({
      x: sliding.x - (34 - i) * 11,
      y: sliding.y - (34 - i) * 1.45,
      age: (34 - i) * 0.09,
    }));
    state.stones.push(sliding);
    state.activeId = sliding.id;
    state.sweeping = true;
    state.mouse = { x: 505, y: 575 }; // screen space: broom ahead of the stone
    state.brushMarks = Array.from({ length: 9 }, (_, i) => ({
      x1: sliding.x + 16 + i * 7,
      y1: sliding.y - 34 + i * 3,
      x2: sliding.x + 44 + i * 7,
      y2: sliding.y - 6 + i * 3,
      life: 1 - i * 0.09,
    }));
    state.sweepPower = 0.92;
    snapCamera(state.camera, 'chase', sliding.x);
    // Ice spray kicked up by hard sweeping, frozen mid-flight.
    let seed = 424242;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    state.particles = Array.from({ length: 110 }, (_, i) => {
      const kind = i % 9 === 0 ? 'mist' : i % 5 === 0 ? 'shard' : 'ice';
      return {
        x: sliding.x + 18 + Math.pow(rand(), 1.4) * 120,
        y: sliding.y - 38 + rand() * 76,
        z: kind === 'mist' ? rand() * 12 : Math.pow(rand(), 1.5) * 52,
        vx: 0, vy: 0, vz: 0,
        life: 0.55 + rand() * 0.6, maxLife: 1.2,
        size: kind === 'mist' ? 10 + rand() * 14 : kind === 'shard' ? 2 + rand() * 3 : 0.7 + Math.pow(rand(), 2.2) * 2.4,
        colour: '#ffffff',
        grav: 0,
        kind,
        rot: rand() * Math.PI * 2,
        seed: rand() * 100,
      };
    });
    state.headline = 'SWEEP! SWEEP! HARDER!';
    state.subline = 'Wiggle the mouse fast — the harder you sweep, the farther it runs';
  } else if (name === 'score') {
    state.phase = 'endScore';
    state.scores = [[2, 0, 2, null], [0, 1, 0, null]];
    state.totals = [4, 1];
    state.thrownCount = [6, 6];
    state.headline = 'END 3 · YOU SCORE 2';
    state.subline = 'Gold rings mark the counting stones · hammer stays with the rival';
    state.hammer = 1;
    state.bannerText = 'YOU SCORE 2';
    state.phaseTimer = 2.0;
    snapCamera(state.camera, 'house', SHEET.houseX);
    let seed = 777;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const colours = ['#f5b921', '#ffffff', '#ff8b96'];
    state.particles = Array.from({ length: 80 }, (_, i) => ({
      x: SHEET.houseX + (rand() - 0.5) * 300,
      y: SHEET.houseY + (rand() - 0.5) * 300,
      z: 40 + rand() * 150,
      vx: 0, vy: 0, vz: 0,
      life: 1.8, maxLife: 2.4,
      size: 1.3 + rand() * 1.7,
      colour: colours[i % colours.length],
      grav: 0,
      kind: 'confetti',
      rot: rand() * Math.PI * 2,
      flutter: rand() * Math.PI * 2,
      seed: rand() * 100,
    }));
  }
  // Crowd presets so each honest frame catches a reaction: cover
  // mid-cheer, aim holding its breath, sweep shouting, score in
  // full wave with streamers down.
  const crowd = ensureCrowd(state);
  if (name === 'cover') {
    crowd.excite = [0.95, 0.6];
    reactCrowd(state, 'cheer', { side: 0 });
  } else if (name === 'aim') {
    crowd.excite = [0.55, 0.5];
    crowd.tense = 0.85;
  } else if (name === 'sweep') {
    crowd.excite = [1.05, 0.85];
    crowd.tense = 0.7;
    reactCrowd(state, 'cheer', { side: 0 });
    crowd.bubbles.push({
      side: 1, x: 820, row: 2, text: 'SWEEP!', colour: '#8e1f2d', age: 0.3, life: 1.7,
    });
  } else if (name === 'score') {
    crowd.excite = [1.35, 0.55];
    reactCrowd(state, 'score', { side: 0 });
    crowd.waveT = 1.05; // wave mid-stand for the frame
    for (const streamer of crowd.streamers) {
      streamer.y = 40 + Math.random() * 300;
      streamer.age = 0.6;
    }
  }
  for (const bubble of crowd.bubbles) bubble.age = Math.max(bubble.age, 0.3);
  for (const sticker of crowd.stickers) sticker.age = Math.max(sticker.age, 0.25);
  return state;
}
