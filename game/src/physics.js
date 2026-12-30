// Stone motion: ice friction, handle curl, sweeping and collisions.
// Pure functions over plain stone objects, so the AI and the shot preview
// can run the same simulation the live game uses.

import { PHYSICS, SHEET, STONE_RADIUS, clamp, distance } from './config.js';

let nextStoneId = 1;

export function makeStone(team, x, y) {
  return {
    id: nextStoneId++,
    team,
    x,
    y,
    vx: 0,
    vy: 0,
    spin: 0,
    moving: false,
    removed: false,
    touched: false,
    crossedHog: x >= SHEET.hogX,
    trail: [],
    // Animation state, written by collisions and read by the renderer:
    // squash is the impact dent (1 = round), settle is the little
    // sink-and-recover when a stone stops, spinVel is handle rotation
    // speed in radians per second.
    squash: 0,
    squashAngle: 0,
    settle: 0,
    spinVel: 0,
    rotation: 0,
    wasMoving: false,
  };
}

export function speedOf(stone) {
  return Math.hypot(stone.vx, stone.vy);
}

export function anyMoving(stones) {
  return stones.some((s) => !s.removed && speedOf(s) > PHYSICS.stopSpeed);
}

// Advance every stone by dt seconds. `sweep` is the brushing intensity
// (0..1) in front of the sliding stone: harder sweeping warms the ice
// more, so the stone runs farther and holds its line. Collision events
// are pushed into `events` when given, for sparks and sound.
export function stepStones(stones, dt, sweep, activeId, events = null) {
  const sweepAmt = typeof sweep === 'number' ? clamp(sweep, 0, 1) : sweep ? 1 : 0;
  const live = stones.filter((s) => !s.removed);
  for (const stone of live) {
    const speed = speedOf(stone);
    if (speed <= 0) continue;
    const swept = stone.id === activeId ? sweepAmt : 0;
    const friction =
      PHYSICS.friction * (1 - swept * (1 - PHYSICS.sweptFrictionFactor));
    const ux = stone.vx / speed;
    const uy = stone.vy / speed;
    // Curl bends the stone sideways, strongest as it slows down.
    const curlScale = clamp(190 / (speed + 90), 0.35, 1.5);
    const curlAccel =
      PHYSICS.curl * stone.spin * curlScale * (1 - swept * (1 - PHYSICS.sweptCurlFactor));
    stone.vx += (-uy * curlAccel - ux * friction) * dt;
    stone.vy += (ux * curlAccel - uy * friction) * dt;
    if (speedOf(stone) < PHYSICS.stopSpeed && speed < 26) {
      stone.vx = 0;
      stone.vy = 0;
    }
    stone.x += stone.vx * dt;
    stone.y += stone.vy * dt;
    if (stone.x >= SHEET.hogX) stone.crossedHog = true;
    for (const point of stone.trail) point.age = (point.age ?? 0) + dt;
    // The polished track lingers on the ice for seconds, frosting
    // back over; points are spaced by distance so slow stones do not
    // pile up hundreds of overlapping segments.
    stone.trail = stone.trail.filter((point) => (point.age ?? 0) < 5.5);
    if (speedOf(stone) > 24) {
      const last = stone.trail[stone.trail.length - 1];
      if (!last || Math.hypot(stone.x - last.x, stone.y - last.y) > 7) {
        stone.trail.push({ x: stone.x, y: stone.y, age: 0 });
        if (stone.trail.length > 240) stone.trail.shift();
      }
    }
  }
  collide(live, events);
  for (const stone of live) {
    // Out of the sheet sideways or through the back line: removed.
    if (
      stone.y < SHEET.top - 6 ||
      stone.y > SHEET.bottom + 6 ||
      stone.x > SHEET.right + 10 ||
      stone.x < SHEET.left - 30
    ) {
      stone.removed = true;
      stone.vx = 0;
      stone.vy = 0;
    }
  }
}

function collide(live, events = null) {
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i];
      const b = live[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = STONE_RADIUS * 2;
      if (dist === 0 || dist >= minDist) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      // Equal masses: swap the normal components, damped by restitution.
      const aNormal = a.vx * nx + a.vy * ny;
      const bNormal = b.vx * nx + b.vy * ny;
      const impulse = ((bNormal - aNormal) * (1 + PHYSICS.restitution)) / 2;
      a.vx += impulse * nx;
      a.vy += impulse * ny;
      b.vx -= impulse * nx;
      b.vy -= impulse * ny;
      a.touched = true;
      b.touched = true;
      if (Math.abs(impulse) > 24) {
        const strength = clamp(Math.abs(impulse) / 190, 0.15, 1);
        // Both stones dent along the impact axis and the struck stone
        // picks up handle spin, so a take-out visibly winds it up.
        a.squash = Math.max(a.squash ?? 0, strength);
        b.squash = Math.max(b.squash ?? 0, strength);
        a.squashAngle = Math.atan2(ny, nx);
        b.squashAngle = Math.atan2(ny, nx);
        b.spinVel = (b.spinVel ?? 0) + impulse * 0.012;
        a.spinVel = (a.spinVel ?? 0) - impulse * 0.006;
        if (events) {
          events.push({
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            nx, ny,
            strength,
          });
        }
      }
      a.spin *= 0.4;
      b.spin *= 0.4;
    }
  }
}

// After a shot settles: a stone that never crossed the hog line and touched
// nothing is taken out, as in the real game.
export function applyHogRule(stones, thrownId) {
  const thrown = stones.find((s) => s.id === thrownId);
  if (thrown && !thrown.removed && !thrown.crossedHog && !thrown.touched) {
    thrown.removed = true;
    return true;
  }
  return false;
}

// Curling scoring: only the team closest to the button scores, one point
// for each of its stones nearer than the rival's best.
export function scoreEnd(stones) {
  const inHouse = stones
    .filter((s) => !s.removed)
    .map((s) => ({ team: s.team, dist: distance(s.x, s.y, SHEET.houseX, SHEET.houseY) }))
    .filter((s) => s.dist <= SHEET.rings[0] + STONE_RADIUS)
    .sort((a, b) => a.dist - b.dist);
  if (inHouse.length === 0) return { team: -1, points: 0, counting: [] };
  const winner = inHouse[0].team;
  const counting = [];
  for (const stone of inHouse) {
    if (stone.team !== winner) break;
    counting.push(stone);
  }
  return { team: winner, points: counting.length, counting };
}

// Simulate a delivery on copies, for the dotted aim preview.
export function previewPath(stones, team, angle, power, spin) {
  const copies = stones
    .filter((s) => !s.removed)
    .map((s) => ({ ...s, trail: [] }));
  const thrown = makeStone(team, SHEET.hackX, SHEET.houseY);
  thrown.vx = Math.cos(angle) * power;
  thrown.vy = Math.sin(angle) * power;
  thrown.spin = spin;
  copies.push(thrown);
  const points = [];
  for (let step = 0; step < 420; step++) {
    stepStones(copies, 1 / 60, false, -1);
    if (step % 6 === 0) points.push({ x: thrown.x, y: thrown.y });
    if (thrown.removed || speedOf(thrown) === 0) break;
  }
  return { points, rest: { x: thrown.x, y: thrown.y, removed: thrown.removed } };
}
