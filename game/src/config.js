// Shared dimensions and match rules for Button & Broom.
// The sheet runs left to right: stones are delivered from the hack on the
// left toward the house on the right, all in a 1280x720 logical rink.

export const VIEW = { width: 1280, height: 720 };

export const SHEET = {
  left: 70,
  right: 1210,
  top: 118,
  bottom: 648,
  hackX: 185,
  hogX: 745,
  houseX: 1042,
  houseY: 383,
  rings: [148, 102, 58, 24],
};

export const STONE_RADIUS = 17;
export const STONES_PER_END = 6;
export const ENDS_IN_MATCH = 4;

export const TEAMS = [
  { id: 'you', name: 'YOU', colour: '#d63a4a', dark: '#8e1f2d', light: '#ff8b96' },
  { id: 'rival', name: 'RIVAL', colour: '#2f6fd0', dark: '#1b4486', light: '#8dbcff' },
];

export const PHYSICS = {
  // Pixels per second squared of plain ice friction.
  friction: 46,
  // Extra sideways acceleration from the handle (curl), scaled by speed.
  curl: 9,
  // Sweeping warms the ice: less friction, and the stone holds its line.
  sweptFrictionFactor: 0.68,
  sweptCurlFactor: 0.5,
  restitution: 0.94,
  stopSpeed: 4,
  minPower: 215,
  maxPower: 430,
};

export function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

export function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}
