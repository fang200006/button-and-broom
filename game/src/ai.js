// The rival skip: reads the house, then picks a draw, a guard or a take-out
// and delivers it with human-sized error. It aims by trying candidate shots
// in the same physics the player plays under.

import { PHYSICS, SHEET, clamp, distance } from './config.js';
import { makeStone, scoreEnd, speedOf, stepStones } from './physics.js';

function simulate(stones, team, angle, power, spin) {
  const copies = stones
    .filter((s) => !s.removed)
    .map((s) => ({ ...s, trail: [] }));
  const thrown = makeStone(team, SHEET.hackX, SHEET.houseY);
  thrown.vx = Math.cos(angle) * power;
  thrown.vy = Math.sin(angle) * power;
  thrown.spin = spin;
  copies.push(thrown);
  for (let step = 0; step < 700 && !thrown.removed; step++) {
    stepStones(copies, 1 / 60, false, -1);
    if (!copies.some((s) => !s.removed && speedOf(s) > 0)) break;
  }
  return { copies, thrown };
}

function houseValue(stones, team) {
  const result = scoreEnd(stones);
  if (result.team === team) return result.points * 10;
  if (result.team === -1) return 0;
  return -result.points * 10;
}

function closestOf(stones, team) {
  let best = null;
  for (const stone of stones) {
    if (stone.removed || stone.team !== team) continue;
    const dist = distance(stone.x, stone.y, SHEET.houseX, SHEET.houseY);
    if (!best || dist < best.dist) best = { stone, dist };
  }
  return best;
}

// Choose the rival's delivery. `stonesLeft` counts the rival's remaining
// stones including this one; `random` is injectable for the screenshot rig.
export const DIFFICULTIES = {
  rookie: { name: 'ROOKIE', lineError: 0.034, weightError: 0.1 },
  club: { name: 'CLUB', lineError: 0.016, weightError: 0.045 },
  pro: { name: 'PRO', lineError: 0.007, weightError: 0.02 },
};

export function chooseRivalShot(stones, team, stonesLeft, random = Math.random, difficulty = 'club') {
  const level = DIFFICULTIES[difficulty] ?? DIFFICULTIES.club;
  const rivalBest = closestOf(stones, team);
  const playerBest = closestOf(stones, 1 - team);
  const playerCounting =
    playerBest && playerBest.dist <= SHEET.rings[0] &&
    (!rivalBest || playerBest.dist < rivalBest.dist);

  const targets = [];
  if (playerCounting && stonesLeft > 1) {
    // Take-out weight at the counting stone.
    targets.push({ x: playerBest.stone.x, y: playerBest.stone.y, weight: 1.22, kind: 'takeout' });
  }
  // Draws to the button and to either side of it.
  targets.push({ x: SHEET.houseX, y: SHEET.houseY, weight: 1, kind: 'draw' });
  targets.push({ x: SHEET.houseX - 34, y: SHEET.houseY - 52, weight: 0.97, kind: 'draw' });
  targets.push({ x: SHEET.houseX - 20, y: SHEET.houseY + 64, weight: 0.98, kind: 'draw' });
  if (!playerCounting && stonesLeft > 2) {
    // A guard in front of the house when already counting.
    targets.push({ x: SHEET.houseX - 205, y: SHEET.houseY, weight: 0.86, kind: 'guard' });
  }

  let best = null;
  for (const target of targets) {
    for (const spin of [-1, 1]) {
      for (const powerScale of [0.94, 1, 1.06]) {
        const angle =
          Math.atan2(target.y - SHEET.houseY, target.x - SHEET.hackX) - spin * 0.045;
        const power = clamp(
          powerForDistance(distance(SHEET.hackX, SHEET.houseY, target.x, target.y)) *
            target.weight *
            powerScale,
          PHYSICS.minPower,
          PHYSICS.maxPower,
        );
        const { copies, thrown } = simulate(stones, team, angle, power, spin);
        let value = houseValue(copies, team);
        if (!thrown.removed) {
          value -= distance(thrown.x, thrown.y, target.x, target.y) / 60;
        } else {
          value -= 4;
        }
        if (!best || value > best.value) best = { angle, power, spin, value, kind: target.kind };
      }
    }
  }

  // Human error: a touch of line and weight, never perfect.
  best.angle += (random() - 0.5) * level.lineError;
  best.power = clamp(
    best.power * (1 + (random() - 0.5) * level.weightError),
    PHYSICS.minPower,
    PHYSICS.maxPower,
  );
  return best;
}

// Rough delivery speed whose stone stops `dist` pixels down the sheet.
export function powerForDistance(dist) {
  return Math.sqrt(2 * PHYSICS.friction * Math.max(dist, 1));
}
