// The crowd along both sides of the sheet: tiered stands, railings,
// banners and flags in the same perspective as the ice, filled with
// pre-rendered sticker fans — every face, scarf and sign painted in
// code into a sprite atlas once, then stamped with drawImage. The
// crowd is a system, not wallpaper: it leans in as a stone nears the
// house, shouts while you sweep, erupts on collisions and scores
// (with a wave that rolls down the tiers), sighs at a hogged stone,
// and answers back when you hover or click the stands. The side
// whose team leads stays livelier. Nothing here touches the sheet:
// the stands live outside the boards, and the top-down view shrinks
// them to strips clear of the ice.

import { SHEET, TEAMS, VIEW, clamp } from './config.js';
import { project } from './camera.js';
import { easeOutBack, progress } from './anim.js';

const FONT = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

// Stand geometry in world units. Side 0 sits beyond the top board
// (y < SHEET.top, screen left in perspective), side 1 beyond the
// bottom board. Rows step outward and upward like real tiers.
const ROWS = 4;
const STAND_X0 = 430;
const STAND_X1 = 1272;
const ROW_STEP_X = 36;

function rowY(side, row) {
  const inner = side === 0 ? SHEET.top - 34 : SHEET.bottom + 34;
  return inner + (side === 0 ? -1 : 1) * row * 30;
}
function rowZ(row) {
  return row * 17;
}

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// ------------------------------------------------------------ sprites

const POSES = ['sit', 'clap', 'arms', 'sign', 'flag', 'camera', 'stand'];
const CELL_W = 72;
const CELL_H = 88;
const VARIANTS = 16;

const SKIN = ['#f2c9a4', '#e0a878', '#b97a4e', '#7c4a2d', '#f7dcc0', '#96613c'];
const SWEATER = [
  '#d63a4a', '#2f6fd0', '#f5b921', '#3fae6a', '#7a5fd0', '#e8eef4',
  '#27435f', '#e2703a', '#2a9d8f', '#c94f7c', '#5d7892', '#8e1f2d',
  '#1b4486', '#d9d3c3', '#44546a', '#b3541e',
];
const HAIR = ['#2b2118', '#5a3a1e', '#8a6a3b', '#c9c9c9', '#1c1c22', '#7a2e1d'];

// Scarf colour by variant: a third red, a third blue, a third gold,
// so each stand can bias its fans toward its own team.
function scarfOf(variant) {
  return ['#d63a4a', '#2f6fd0', '#f5b921'][variant % 3];
}
const SIDE_POOLS = [0, 1].map((side) =>
  Array.from({ length: VARIANTS }, (_, v) => v)
    .filter((v) => v % 3 === side || (v % 3 === 2 && v < 8)));

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function heartPath(g, x, y, s) {
  g.beginPath();
  g.moveTo(x, y + s * 0.85);
  g.bezierCurveTo(x - s * 1.15, y + s * 0.1, x - s * 0.62, y - s * 0.85, x, y - s * 0.28);
  g.bezierCurveTo(x + s * 0.62, y - s * 0.85, x + s * 1.15, y + s * 0.1, x, y + s * 0.85);
  g.closePath();
}

function starPath(g, x, y, s) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? s : s * 0.45;
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
}

// One fan, drawn around origin at the seat (bottom centre of cell).
// Sticker style: chunky shapes, a darker outline pass, bright scarf.
function drawFan(g, pose, variant) {
  const skin = SKIN[variant % SKIN.length];
  const sweater = SWEATER[variant % SWEATER.length];
  const scarf = scarfOf(variant);
  const hair = HAIR[(variant * 5 + 2) % HAIR.length];
  const hat = variant % 4 !== 3;
  const standing = pose === 'stand' || pose === 'arms';
  const hipY = standing ? -34 : -22;
  const shoulderY = hipY - 26;
  const headY = shoulderY - 13;

  g.lineCap = 'round';
  // Legs: seated knees forward, standing straight with shoes.
  g.strokeStyle = '#33475c';
  g.lineWidth = 7;
  if (standing) {
    g.beginPath(); g.moveTo(-6, hipY); g.lineTo(-7, -4); g.stroke();
    g.beginPath(); g.moveTo(6, hipY); g.lineTo(7, -4); g.stroke();
    g.fillStyle = '#22384f';
    rr(g, -13, -6, 12, 5, 2); g.fill();
    rr(g, 1, -6, 12, 5, 2); g.fill();
  } else {
    g.beginPath(); g.moveTo(-7, hipY); g.lineTo(-11, -12); g.lineTo(-11, -3); g.stroke();
    g.beginPath(); g.moveTo(7, hipY); g.lineTo(11, -12); g.lineTo(11, -3); g.stroke();
    g.fillStyle = '#22384f';
    rr(g, -17, -5, 12, 5, 2); g.fill();
    rr(g, 5, -5, 12, 5, 2); g.fill();
  }
  // Torso: sweater with a shaded side and a chest stripe.
  g.fillStyle = sweater;
  rr(g, -14, shoulderY, 28, hipY - shoulderY + 6, 8); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.16)';
  rr(g, 4, shoulderY + 2, 10, hipY - shoulderY + 2, 6); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(-14, shoulderY + 12, 28, 4);

  // Arms per pose, sleeves in sweater colour, hands skin.
  const arm = (x1, y1, x2, y2, x3, y3) => {
    g.strokeStyle = sweater;
    g.lineWidth = 6.5;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x3, y3); g.stroke();
    g.fillStyle = skin;
    g.beginPath(); g.arc(x3, y3, 3.6, 0, Math.PI * 2); g.fill();
  };
  if (pose === 'arms' || pose === 'stand') {
    arm(-12, shoulderY + 5, -22, shoulderY - 8, -25, shoulderY - 22);
    arm(12, shoulderY + 5, 22, shoulderY - 8, 25, shoulderY - 22);
  } else if (pose === 'clap') {
    arm(-12, shoulderY + 5, -18, shoulderY - 4, -6, shoulderY - 16);
    arm(12, shoulderY + 5, 18, shoulderY - 4, 6, shoulderY - 16);
    g.strokeStyle = 'rgba(245,185,33,0.9)';
    g.lineWidth = 2;
    for (const dx of [-14, 0, 14]) {
      g.beginPath();
      g.moveTo(dx, shoulderY - 26);
      g.lineTo(dx * 1.25, shoulderY - 33);
      g.stroke();
    }
  } else if (pose === 'sign') {
    arm(-12, shoulderY + 5, -16, shoulderY - 10, -13, shoulderY - 24);
    arm(12, shoulderY + 5, 16, shoulderY - 10, 13, shoulderY - 24);
    g.fillStyle = '#f4f8fc';
    rr(g, -21, shoulderY - 46, 42, 24, 4); g.fill();
    g.strokeStyle = scarf;
    g.lineWidth = 3;
    rr(g, -21, shoulderY - 46, 42, 24, 4); g.stroke();
    if (variant % 2 === 0) {
      g.fillStyle = scarf;
      g.font = `800 13px ${FONT}`;
      g.textAlign = 'center';
      g.fillText('GO!', 0, shoulderY - 29);
      g.textAlign = 'left';
    } else {
      g.fillStyle = '#d63a4a';
      heartPath(g, 0, shoulderY - 34, 8); g.fill();
    }
  } else if (pose === 'flag') {
    arm(-12, shoulderY + 5, -17, shoulderY + 8, -14, hipY + 2);
    arm(12, shoulderY + 5, 19, shoulderY - 6, 20, shoulderY - 18);
    g.strokeStyle = '#8a6a3b';
    g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(20, shoulderY - 4); g.lineTo(20, shoulderY - 48); g.stroke();
    g.fillStyle = scarf;
    g.beginPath();
    g.moveTo(20, shoulderY - 48);
    g.quadraticCurveTo(31, shoulderY - 44, 38, shoulderY - 47);
    g.quadraticCurveTo(31, shoulderY - 38, 20, shoulderY - 34);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath(); g.arc(27, shoulderY - 41, 3.4, 0, Math.PI * 2); g.fill();
  } else if (pose === 'camera') {
    arm(-12, shoulderY + 5, -13, shoulderY - 6, -6, headY + 4);
    arm(12, shoulderY + 5, 13, shoulderY - 6, 6, headY + 4);
    g.fillStyle = '#22384f';
    rr(g, -9, headY - 3, 18, 13, 3); g.fill();
    g.fillStyle = '#9fd8f2';
    g.beginPath(); g.arc(0, headY + 3.5, 4.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f5b921';
    g.fillRect(5, headY - 1, 3.4, 3);
  } else {
    // Seated, hands on knees.
    arm(-12, shoulderY + 5, -16, shoulderY + 14, -11, hipY + 1);
    arm(12, shoulderY + 5, 16, shoulderY + 14, 11, hipY + 1);
  }

  // Scarf: wrap plus a tail down the chest.
  g.fillStyle = scarf;
  rr(g, -10, shoulderY - 5, 20, 8, 4); g.fill();
  g.fillRect(3, shoulderY + 2, 7, 15);
  g.fillStyle = 'rgba(255,255,255,0.5)';
  g.fillRect(3, shoulderY + 13, 7, 2.4);

  // Head, hair or beanie, face.
  g.fillStyle = skin;
  g.beginPath(); g.arc(0, headY, 11, 0, Math.PI * 2); g.fill();
  if (hat) {
    g.fillStyle = variant % 2 === 0 ? scarf : '#33475c';
    g.beginPath(); g.arc(0, headY - 2, 11.4, Math.PI * 1.02, Math.PI * 1.98); g.fill();
    rr(g, -11.4, headY - 6, 22.8, 5, 2.4); g.fill();
    g.fillStyle = '#f4f8fc';
    g.beginPath(); g.arc(0, headY - 14, 4, 0, Math.PI * 2); g.fill();
  } else {
    g.fillStyle = hair;
    g.beginPath(); g.arc(0, headY - 2.5, 11, Math.PI * 1.05, Math.PI * 1.95); g.fill();
  }
  if (pose !== 'camera') {
    g.fillStyle = '#22303e';
    g.beginPath(); g.arc(-4, headY + 1, 1.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(4, headY + 1, 1.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#22303e';
    g.lineWidth = 1.7;
    g.beginPath();
    if (pose === 'arms' || pose === 'clap' || pose === 'stand') {
      g.arc(0, headY + 4.5, 3.6, 0.15 * Math.PI, 0.85 * Math.PI);
    } else {
      g.arc(0, headY + 3.4, 3.4, 0.2 * Math.PI, 0.8 * Math.PI);
    }
    g.stroke();
    g.fillStyle = 'rgba(230,120,120,0.45)';
    g.beginPath(); g.arc(-7.4, headY + 4.6, 2.4, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(7.4, headY + 4.6, 2.4, 0, Math.PI * 2); g.fill();
  }
}

let atlas = null;
function fanAtlas() {
  if (atlas !== null) return atlas;
  if (typeof document === 'undefined') {
    atlas = false;
    return atlas;
  }
  const c = document.createElement('canvas');
  c.width = CELL_W * VARIANTS;
  c.height = CELL_H * POSES.length;
  const g = c.getContext('2d');
  const cell = document.createElement('canvas');
  cell.width = CELL_W;
  cell.height = CELL_H;
  const cg = cell.getContext('2d');
  POSES.forEach((pose, pi) => {
    for (let v = 0; v < VARIANTS; v++) {
      cg.clearRect(0, 0, CELL_W, CELL_H);
      cg.save();
      cg.translate(CELL_W / 2, CELL_H - 3);
      drawFan(cg, pose, v);
      cg.restore();
      // Sticker border: a white silhouette stamped around the fan.
      const sil = document.createElement('canvas');
      sil.width = CELL_W;
      sil.height = CELL_H;
      const sg = sil.getContext('2d');
      sg.drawImage(cell, 0, 0);
      sg.globalCompositeOperation = 'source-in';
      sg.fillStyle = 'rgba(244,248,252,0.92)';
      sg.fillRect(0, 0, CELL_W, CELL_H);
      const ox = v * CELL_W;
      const oy = pi * CELL_H;
      for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1.5, -1.5], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5]]) {
        g.drawImage(sil, ox + dx, oy + dy);
      }
      g.drawImage(cell, ox, oy);
    }
  });
  atlas = c;
  return atlas;
}

// The seated crowd, laid out once: deterministic seats, aisles and a
// few empty chairs, so every frame stamps the same people.
const FANS = [];
for (let side = 0; side < 2; side++) {
  for (let row = 0; row < ROWS; row++) {
    let col = 0;
    for (let x = STAND_X0 + 26 + (row % 2) * 17; x < STAND_X1 - 10; x += ROW_STEP_X, col++) {
      if (col % 9 === 4) continue; // stair aisle
      const h = hash(side * 1000 + row * 131 + col * 17);
      if (h < 0.07) continue; // empty seat
      const pool = SIDE_POOLS[side];
      FANS.push({
        side, row, col, x,
        y: rowY(side, row),
        z: rowZ(row),
        h,
        h2: hash(side * 733 + row * 57 + col * 29),
        variant: pool[Math.floor(hash(side * 391 + row * 91 + col * 13) * pool.length)],
        basePose: h < 0.52 ? 'sit' : h < 0.64 ? 'clap' : h < 0.74 ? 'sign'
          : h < 0.83 ? 'flag' : h < 0.91 ? 'camera' : 'arms',
      });
    }
  }
}

// ------------------------------------------------------------ state

export function makeCrowd() {
  return {
    excite: [0.35, 0.35],
    mood: 'idle',
    moodT: 0,
    tense: 0,
    waveT: 9,
    waveSide: 0,
    bubbles: [],
    stickers: [],
    streamers: [],
    shoutT: 0,
    hoverSide: -1,
    hoverT: 0,
    stickerT: 0,
  };
}

export function ensureCrowd(state) {
  if (!state.crowd) state.crowd = makeCrowd();
  return state.crowd;
}

const SHOUTS = ['SWEEP!', 'HARD!', 'GO GO GO!', 'SWEEP! SWEEP!'];
const CHEERS = ['YAY!', 'YES!', 'WOO!', 'LET’S GO!'];

function spawnBubble(crowd, side, x, text, colour = '#22384f') {
  crowd.bubbles.push({
    side, x, row: 1 + Math.floor(Math.random() * 3),
    text, colour, age: 0, life: 1.7,
  });
  if (crowd.bubbles.length > 7) crowd.bubbles.shift();
}

function spawnStickers(crowd, x, y, count, spread = 46) {
  const kinds = ['heart', 'star', 'clap', 'note'];
  for (let i = 0; i < count; i++) {
    crowd.stickers.push({
      x: x + (Math.random() - 0.5) * spread,
      y: y + (Math.random() - 0.5) * 26,
      vx: (Math.random() - 0.5) * 34,
      vy: -46 - Math.random() * 52,
      kind: kinds[Math.floor(Math.random() * kinds.length)],
      colour: ['#d63a4a', '#f5b921', '#2f6fd0', '#3fae6a'][Math.floor(Math.random() * 4)],
      size: 8 + Math.random() * 7,
      rot: (Math.random() - 0.5) * 0.7,
      age: 0,
      life: 1.25 + Math.random() * 0.5,
    });
  }
  if (crowd.stickers.length > 60) {
    crowd.stickers.splice(0, crowd.stickers.length - 60);
  }
}

function spawnStreamers(crowd, side) {
  for (let i = 0; i < 26; i++) {
    const fromLeft = side === 0 ? Math.random() < 0.75 : Math.random() < 0.25;
    crowd.streamers.push({
      x: fromLeft ? 30 + Math.random() * 300 : VIEW.width - 330 + Math.random() * 300,
      y: -30 - Math.random() * 190,
      vx: (fromLeft ? 1 : -1) * (14 + Math.random() * 30),
      vy: 52 + Math.random() * 46,
      len: 34 + Math.random() * 40,
      colour: ['#d63a4a', '#2f6fd0', '#f5b921', '#ffffff', '#3fae6a'][i % 5],
      phase: Math.random() * Math.PI * 2,
      age: 0,
      life: 3.4,
    });
  }
  if (crowd.streamers.length > 80) {
    crowd.streamers.splice(0, crowd.streamers.length - 80);
  }
}

// Game events the crowd answers. `side` is the team (0 red stand,
// 1 blue stand) the moment belongs to.
export function reactCrowd(state, kind, opts = {}) {
  const crowd = ensureCrowd(state);
  const side = opts.side ?? 0;
  if (kind === 'release') {
    crowd.excite[side] = Math.min(1.25, crowd.excite[side] + 0.5);
    crowd.excite[1 - side] = Math.min(1.1, crowd.excite[1 - side] + 0.22);
    spawnBubble(crowd, side, 560 + Math.random() * 220, 'OOOH…');
    spawnBubble(crowd, 1 - side, 760 + Math.random() * 260, 'OOOH…');
  } else if (kind === 'hit') {
    const strength = opts.strength ?? 0.6;
    crowd.excite[0] = Math.min(1.3, crowd.excite[0] + 0.3 + strength * 0.55);
    crowd.excite[1] = Math.min(1.3, crowd.excite[1] + 0.3 + strength * 0.55);
    spawnBubble(crowd, side, 900 + Math.random() * 200, strength > 0.7 ? 'WHAT A HIT!' : 'YES!');
    if (strength > 0.72) {
      crowd.waveT = 0;
      crowd.waveSide = side;
    }
  } else if (kind === 'cheer') {
    crowd.excite[side] = Math.min(1.3, crowd.excite[side] + 0.55);
    spawnBubble(crowd, side, 880 + Math.random() * 240, CHEERS[Math.floor(Math.random() * CHEERS.length)]);
  } else if (kind === 'score') {
    crowd.excite[side] = 1.35;
    crowd.excite[1 - side] = Math.max(crowd.excite[1 - side], 0.55);
    crowd.waveT = 0;
    crowd.waveSide = side;
    spawnStreamers(crowd, side);
    spawnBubble(crowd, side, 940, 'YESSS!');
    spawnBubble(crowd, side, 700, CHEERS[Math.floor(Math.random() * CHEERS.length)]);
    const anchor = side === 0 ? { x: 190, y: 300 } : { x: VIEW.width - 190, y: 300 };
    spawnStickers(crowd, anchor.x, anchor.y, 12, 130);
  } else if (kind === 'sigh') {
    crowd.mood = 'sigh';
    crowd.moodT = 1.7;
    crowd.excite[side] = Math.max(0.12, crowd.excite[side] - 0.35);
    spawnBubble(crowd, side, 820 + Math.random() * 200, 'aww…', '#5d7892');
  } else if (kind === 'click') {
    crowd.excite[side] = Math.min(1.35, crowd.excite[side] + 0.75);
    if (crowd.waveT > 2.4 && Math.random() < 0.45) {
      crowd.waveT = 0;
      crowd.waveSide = side;
    }
    const pos = opts.pos ?? { x: side === 0 ? 170 : VIEW.width - 170, y: 320 };
    spawnStickers(crowd, pos.x, pos.y, 9, 70);
    spawnBubble(crowd, side, 640 + Math.random() * 420,
      CHEERS[Math.floor(Math.random() * CHEERS.length)]);
  }
}

// Which stand (if any) a screen point is over. The sheet quad is
// projected and the point tested against its edges, so the answer
// tracks every camera; HUD bands top and bottom never count.
export function crowdSideAt(state, pos) {
  const cam = state.camera;
  if (cam.tilt < 0.2) {
    if (pos.y < 112 && pos.x > 345) return 0;
    if (pos.y > 712) return 1;
    return -1;
  }
  if (pos.y < 142 || pos.y > 654) return -1;
  const corners = [
    project(cam, SHEET.left, SHEET.top),
    project(cam, SHEET.right, SHEET.top),
    project(cam, SHEET.right, SHEET.bottom),
    project(cam, SHEET.left, SHEET.bottom),
  ];
  const edgeX = (a, b) => {
    const t = clamp((pos.y - a.y) / ((b.y - a.y) || 1e-6), 0, 1);
    return a.x + (b.x - a.x) * t;
  };
  const leftEdge = edgeX(corners[0], corners[1]);
  const rightEdge = edgeX(corners[3], corners[2]);
  if (pos.x < leftEdge - 8) return 0;
  if (pos.x > rightEdge + 8) return 1;
  return -1;
}

export function updateCrowd(state, dt) {
  const crowd = ensureCrowd(state);
  // Baseline liveliness; the leading team's stand stays hotter.
  for (let side = 0; side < 2; side++) {
    let base = 0.3;
    if (state.totals[side] > state.totals[1 - side]) base += 0.24;
    if (state.phase === 'menu') base += 0.14;
    if (crowd.hoverSide === side) base += 0.3;
    crowd.excite[side] += (base - crowd.excite[side]) * Math.min(1, dt * 0.4);
  }
  crowd.moodT = Math.max(0, crowd.moodT - dt);
  if (crowd.moodT === 0) crowd.mood = 'idle';
  crowd.waveT += dt;

  // Tension: aiming holds breath, a stone closing on the house
  // brings both stands to their feet.
  let tenseTarget = 0;
  if (state.phase === 'aim' || state.phase === 'charging' || state.phase === 'aiWait') {
    tenseTarget = 0.4;
  } else if (state.phase === 'sliding') {
    const active = state.stones.find((s) => s.id === state.activeId);
    if (active) tenseTarget = clamp((active.x - 720) / 320, 0, 1);
  } else if (state.phase === 'endScore' || state.phase === 'gameOver') {
    tenseTarget = 0.15;
  }
  crowd.tense += (tenseTarget - crowd.tense) * Math.min(1, dt * 2.6);

  // Hovering a stand warms it up and pops the odd sticker.
  crowd.hoverSide = state.mouse ? crowdSideAt(state, state.mouse) : -1;
  if (crowd.hoverSide >= 0) {
    crowd.hoverT += dt;
    crowd.stickerT -= dt;
    if (crowd.stickerT <= 0) {
      spawnStickers(crowd, state.mouse.x, state.mouse.y - 8, 2, 34);
      crowd.stickerT = 0.42;
    }
  } else {
    crowd.hoverT = 0;
  }

  // Sweeping gets shouted encouragement from both sides.
  crowd.shoutT -= dt;
  if (state.sweeping && crowd.shoutT <= 0) {
    const active = state.stones.find((s) => s.id === state.activeId);
    const nearX = active ? clamp(active.x + 90, 520, 1180) : 800;
    spawnBubble(crowd, Math.random() < 0.5 ? 0 : 1, nearX,
      SHOUTS[Math.floor(Math.random() * SHOUTS.length)], '#8e1f2d');
    crowd.excite[0] = Math.min(1.2, crowd.excite[0] + 0.12);
    crowd.excite[1] = Math.min(1.2, crowd.excite[1] + 0.12);
    crowd.shoutT = 0.95;
  }

  for (const b of crowd.bubbles) b.age += dt;
  crowd.bubbles = crowd.bubbles.filter((b) => b.age < b.life);
  for (const s of crowd.stickers) {
    s.age += dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vy -= 26 * dt;
    s.rot += dt * 0.6;
  }
  crowd.stickers = crowd.stickers.filter((s) => s.age < s.life);
  for (const s of crowd.streamers) {
    s.age += dt;
    s.x += s.vx * dt + Math.sin(state.time * 2.6 + s.phase) * 22 * dt;
    s.y += s.vy * dt;
  }
  crowd.streamers = crowd.streamers.filter((s) => s.age < s.life && s.y < VIEW.height + 60);
}

// ------------------------------------------------------------ drawing

function poly(ctx, cam, points) {
  ctx.beginPath();
  points.forEach(([x, y, z = 0], i) => {
    const p = project(cam, x, y, z);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
}

const BANNERS = [
  ['BUTTON & BROOM', 'SWEEP HARD!', 'GO RED!'],
  ['BUTTON & BROOM', 'HOUSE PARTY', 'GO BLUE!'],
];

function drawBanner(ctx, cam, side, x0, x1, text, colour, textColour = '#ffffff') {
  const y = side === 0 ? SHEET.top - 17 : SHEET.bottom + 17;
  const a = project(cam, x0, y, 2);
  const b = project(cam, x1, y, 2);
  const aTop = project(cam, x0, y, 19);
  const bTop = project(cam, x1, y, 19);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(bTop.x, bTop.y);
  ctx.lineTo(aTop.x, aTop.y);
  ctx.closePath();
  ctx.fill();
  const mid = project(cam, (x0 + x1) / 2, y, 10.5);
  let angle = Math.atan2(bTop.y - aTop.y, bTop.x - aTop.x);
  if (Math.cos(angle) < 0) angle += Math.PI;
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const size = clamp(13.5 * mid.s, 6, 14);
  if (width < 46) return;
  ctx.save();
  ctx.translate(mid.x, mid.y);
  ctx.rotate(angle);
  ctx.font = `800 ${size}px ${FONT}`;
  const textW = ctx.measureText(text).width;
  if (textW > width * 0.92) ctx.scale((width * 0.92) / textW, 1);
  ctx.fillStyle = textColour;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0.5);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawFlag(ctx, cam, state, side, x) {
  const y = rowY(side, ROWS - 1) + (side === 0 ? -14 : 14);
  const base = project(cam, x, y, rowZ(ROWS - 1) + 6);
  const top = project(cam, x, y, rowZ(ROWS - 1) + 74);
  if (top.x < -60 || top.x > VIEW.width + 60) return;
  ctx.strokeStyle = 'rgba(220,232,244,0.8)';
  ctx.lineWidth = Math.max(1, 2 * top.s);
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.lineTo(top.x, top.y);
  ctx.stroke();
  const dir = side === 0 ? 1 : -1;
  const len = clamp(46 * top.s, 12, 52);
  const hgt = clamp(24 * top.s, 7, 27);
  const wave = (t) => Math.sin(state.time * 5.2 + x * 0.05 + t * 4.4) * hgt * 0.16 * t;
  ctx.fillStyle = TEAMS[side].colour;
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  for (let i = 1; i <= 4; i++) {
    const t = i / 4;
    ctx.lineTo(top.x + dir * len * t, top.y + wave(t));
  }
  for (let i = 4; i >= 0; i--) {
    const t = i / 4;
    ctx.lineTo(top.x + dir * len * t, top.y + hgt + wave(t));
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(top.x + dir * len * 0.42, top.y + hgt * 0.5 + wave(0.42),
    Math.max(1.6, hgt * 0.2), 0, Math.PI * 2);
  ctx.fill();
}

function fanPose(fan, crowd, waveLift) {
  if (crowd.mood === 'sigh' && crowd.moodT > 0) return 'sit';
  const excite = crowd.excite[fan.side];
  if (waveLift > 0.32) return fan.h < 0.55 ? 'arms' : 'stand';
  if (excite > 0.78 && fan.h < 0.58) {
    return fan.h2 < 0.4 ? 'arms' : fan.h2 < 0.72 ? 'clap' : 'stand';
  }
  if (crowd.tense > 0.55 && fan.h < 0.42) {
    return fan.h2 < 0.55 ? 'stand' : fan.basePose;
  }
  return fan.basePose;
}

function drawFans(ctx, state, topDown) {
  const cam = state.camera;
  const crowd = ensureCrowd(state);
  const img = fanAtlas();
  // Wave front sweeps down the sheet and back, tier by tier.
  const waveActive = crowd.waveT < 2.6;
  const waveX = STAND_X0 + (crowd.waveT / 2.6) * (STAND_X1 - STAND_X0 + 240) - 120;
  const sorted = [...FANS].sort((a, b) => b.x - a.x || b.row - a.row);
  for (const fan of sorted) {
    if (topDown && fan.row > 1) continue;
    const p = project(cam, fan.x, fan.y, fan.z);
    if (p.x < -70 || p.x > VIEW.width + 70 || p.y < -90 || p.y > VIEW.height + 40) continue;
    const excite = crowd.excite[fan.side];
    let waveLift = 0;
    if (waveActive && fan.side === crowd.waveSide) {
      const d = (fan.x - waveX) / 105;
      waveLift = Math.exp(-d * d);
    }
    const sigh = crowd.mood === 'sigh' && crowd.moodT > 0;
    const bounceAmp = sigh ? 0.4 : 1.1 + excite * 3.4 + crowd.tense * 1.2;
    const bounce = Math.abs(Math.sin(state.time * (2.1 + excite * 2.6) + fan.h * 39)) * bounceAmp;
    const sizeScale = topDown ? 0.4 : clamp(p.s, 0.32, 1.5);
    const h = clamp(54 * sizeScale, 11, 72);
    const w = h * (CELL_W / CELL_H);
    const lean = (fan.side === 0 ? 1 : -1) * crowd.tense * clamp(5 * p.s, 0, 6);
    const sway = Math.sin(state.time * 1.7 + fan.h2 * 31) * (0.6 + excite * 1.5);
    const lift = waveLift * clamp(17 * p.s, 4, 20) + bounce * clamp(p.s, 0.4, 1.2);
    const droop = sigh ? clamp(3.4 * p.s, 1, 4) : 0;
    const alpha = topDown
      ? 0.95
      : clamp(1.18 - p.depth / 1750, 0.42, 1) * clamp((p.depth - 260) / 300, 0.35, 1)
        * clamp((cam.tilt - 0.04) / 0.3, 0, 1);
    if (alpha <= 0.02) continue;
    // Seat shadow grounds the sticker on its tier.
    ctx.globalAlpha = alpha * 0.22;
    ctx.fillStyle = '#0a1626';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 1.5, w * 0.34, Math.max(1.2, h * 0.045), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha;
    if (img) {
      const pose = fanPose(fan, crowd, waveLift);
      ctx.drawImage(
        img,
        fan.variant * CELL_W, POSES.indexOf(pose) * CELL_H, CELL_W, CELL_H,
        p.x - w / 2 + lean + sway, p.y - h - lift + droop, w, h,
      );
    } else {
      // No-document fallback: a simple head-and-shoulders dot.
      ctx.fillStyle = SWEATER[fan.variant % SWEATER.length];
      ctx.beginPath();
      ctx.arc(p.x + lean, p.y - h * 0.55 - lift, h * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// Camera flashes twinkling out of the tiers.
function drawFlashes(ctx, state) {
  const cam = state.camera;
  for (let i = 0; i < 26; i++) {
    const cycle = (state.time * 0.11 + hash(i * 7.3)) % 1;
    if (cycle > 0.018) continue;
    const side = i % 2;
    const row = Math.floor(hash(i * 3.1) * ROWS);
    const x = STAND_X0 + 60 + hash(i * 5.7) * (STAND_X1 - STAND_X0 - 120);
    const p = project(cam, x, rowY(side, row), rowZ(row) + 30);
    if (p.x < 0 || p.x > VIEW.width || p.y < 0 || p.y > VIEW.height) continue;
    const r = clamp(13 * p.s, 4, 15) * (1 - cycle / 0.018 * 0.4);
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffffff';
    starPath(ctx, p.x, p.y, r);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function drawCrowdStands(ctx, state) {
  const cam = state.camera;
  ensureCrowd(state);
  if (cam.tilt < 0.2) {
    // Top down: simplified strips clear of the sheet and the HUD.
    ctx.fillStyle = '#1b3049';
    ctx.fillRect(345, 4, VIEW.width - 345, 108);
    ctx.fillRect(0, VIEW.height - 66, VIEW.width, 66);
    ctx.fillStyle = '#22384f';
    ctx.fillRect(345, 58, VIEW.width - 345, 4);
    ctx.font = `800 15px ${FONT}`;
    ctx.fillStyle = '#9fb6cc';
    ctx.textAlign = 'right';
    ctx.fillText('BUTTON & BROOM · CURLING CLUB', VIEW.width - 24, 30);
    ctx.textAlign = 'left';
    drawFans(ctx, state, true);
    return;
  }

  for (let side = 0; side < 2; side++) {
    const out = side === 0 ? -1 : 1;
    // Back wall behind the top tier, with a long club banner.
    const wallY = rowY(side, ROWS - 1) + out * 20;
    ctx.fillStyle = side === 0 ? '#16283d' : '#132234';
    poly(ctx, cam, [
      [STAND_X0 - 30, wallY, 0], [STAND_X1 + 40, wallY, 0],
      [STAND_X1 + 40, wallY, 92], [STAND_X0 - 30, wallY, 92],
    ]);
    ctx.fill();
    ctx.fillStyle = 'rgba(245,185,33,0.16)';
    poly(ctx, cam, [
      [STAND_X0 - 30, wallY, 84], [STAND_X1 + 40, wallY, 84],
      [STAND_X1 + 40, wallY, 92], [STAND_X0 - 30, wallY, 92],
    ]);
    ctx.fill();

    // Tier bands, outer (higher) first.
    for (let row = ROWS - 1; row >= 0; row--) {
      const y = rowY(side, row);
      ctx.fillStyle = ['#2a4a6b', '#24425f', '#1f3a54', '#1a324a'][row];
      poly(ctx, cam, [
        [STAND_X0 - 16, y - 17, rowZ(row) - 5], [STAND_X1 + 24, y - 17, rowZ(row) - 5],
        [STAND_X1 + 24, y + 17, rowZ(row) - 5], [STAND_X0 - 16, y + 17, rowZ(row) - 5],
      ]);
      ctx.fill();
      // Lit front lip of each tier.
      ctx.strokeStyle = 'rgba(190,214,236,0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let x = STAND_X0 - 16; x <= STAND_X1 + 24; x += 56) {
        const p = project(cam, x, y - out * 17, rowZ(row) - 4);
        if (x === STAND_X0 - 16) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    // Advertising fascia along the front of the stand.
    const segments = [[640, 836], [856, 1052], [1072, 1248]];
    segments.forEach(([x0, x1], i) => {
      drawBanner(ctx, cam, side, x0, x1, BANNERS[side][i],
        i === 2 ? TEAMS[side].dark : i === 1 ? '#27435f' : '#e8eef4',
        i === 0 ? '#22384f' : '#ffffff');
    });

    // Railing between the front row and the boards.
    const railY = side === 0 ? SHEET.top - 20 : SHEET.bottom + 20;
    ctx.strokeStyle = 'rgba(220,232,244,0.75)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let x = STAND_X0; x <= STAND_X1; x += 48) {
      const p = project(cam, x, railY, 27);
      if (x === STAND_X0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.lineWidth = 1.2;
    for (let x = STAND_X0 + 24; x < STAND_X1; x += 96) {
      const a = project(cam, x, railY, 8);
      const b = project(cam, x, railY, 27);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    for (const fx of [560, 806, 1052, 1246]) drawFlag(ctx, cam, state, side, fx);
  }

  drawFans(ctx, state, false);
  drawFlashes(ctx, state);
}

// ------------------------------------------------------------ fx layer

function drawSticker(ctx, s, alpha) {
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.rot);
  const pop = easeOutBack(progress(s.age, 0.22));
  ctx.scale(pop, pop);
  ctx.globalAlpha = alpha;
  // White sticker backing, slightly larger than the icon.
  ctx.fillStyle = 'rgba(244,248,252,0.95)';
  if (s.kind === 'heart') {
    heartPath(ctx, 0, 0, s.size * 1.22); ctx.fill();
    ctx.fillStyle = s.colour;
    heartPath(ctx, 0, 0, s.size); ctx.fill();
  } else if (s.kind === 'star') {
    starPath(ctx, 0, 0, s.size * 1.25); ctx.fill();
    ctx.fillStyle = '#f5b921';
    starPath(ctx, 0, 0, s.size); ctx.fill();
  } else if (s.kind === 'note') {
    ctx.beginPath(); ctx.arc(0, 0, s.size * 1.15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = s.colour;
    ctx.beginPath();
    ctx.ellipse(-s.size * 0.32, s.size * 0.42, s.size * 0.42, s.size * 0.3, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(s.size * 0.02, -s.size * 0.85, s.size * 0.16, s.size * 1.3);
    ctx.beginPath();
    ctx.moveTo(s.size * 0.02, -s.size * 0.85);
    ctx.quadraticCurveTo(s.size * 0.85, -s.size * 0.7, s.size * 0.72, -s.size * 0.05);
    ctx.quadraticCurveTo(s.size * 0.45, -s.size * 0.42, s.size * 0.18, -s.size * 0.4);
    ctx.closePath(); ctx.fill();
  } else {
    // Clap: two mitten hands meeting, motion ticks either side.
    ctx.beginPath(); ctx.arc(0, 0, s.size * 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2c9a4';
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(dir * s.size * 0.34, 0);
      ctx.rotate(dir * 0.5);
      rr(ctx, -s.size * 0.3, -s.size * 0.72, s.size * 0.6, s.size * 1.25, s.size * 0.3);
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = '#f5b921';
    ctx.lineWidth = 2;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * s.size * 0.95, -s.size * 0.5);
      ctx.lineTo(dir * s.size * 1.2, -s.size * 0.85);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Bubbles, stickers and streamers ride the overlay layer with the
// particles, so they float over the stands but under the HUD.
export function drawCrowdFx(ctx, state) {
  const cam = state.camera;
  const crowd = ensureCrowd(state);

  // Hover glow: the stand under the mouse lights up a touch.
  if (crowd.hoverSide >= 0 && state.mouse && cam.tilt >= 0.2) {
    const glow = ctx.createRadialGradient(
      state.mouse.x, state.mouse.y, 6, state.mouse.x, state.mouse.y, 120,
    );
    glow.addColorStop(0, 'rgba(245,185,33,0.20)');
    glow.addColorStop(1, 'rgba(245,185,33,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(state.mouse.x, state.mouse.y, 120, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const s of crowd.streamers) {
    const alpha = clamp(1 - s.age / s.life, 0, 1) * 0.9;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = s.colour;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const x = s.x + Math.sin(state.time * 4.4 + s.phase + t * 5.2) * 9 * t;
      const y = s.y + s.len * t;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  for (const b of crowd.bubbles) {
    const p = project(cam, b.x, rowY(b.side, b.row), rowZ(b.row) + 52);
    const rise = easeOutBack(progress(b.age, 0.3));
    const fade = clamp((b.life - b.age) / 0.45, 0, 1);
    const size = clamp(15 * p.s, 10, 17);
    ctx.save();
    ctx.translate(clamp(p.x, 76, VIEW.width - 76), clamp(p.y, 150, 560) - b.age * 13);
    ctx.scale(Math.max(0.01, rise), Math.max(0.01, rise));
    ctx.globalAlpha = fade;
    ctx.font = `800 ${size}px ${FONT}`;
    const w = ctx.measureText(b.text).width + 22;
    const h = size + 15;
    ctx.fillStyle = 'rgba(244,248,252,0.96)';
    rr(ctx, -w / 2, -h, w, h, 9);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-6, -1);
    ctx.lineTo(4, -1);
    ctx.lineTo(-3, 9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = b.colour;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.text, 0, -h / 2 + 0.5);
    ctx.restore();
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  for (const s of crowd.stickers) {
    const alpha = clamp((s.life - s.age) / 0.4, 0, 1);
    drawSticker(ctx, s, alpha);
  }
  ctx.globalAlpha = 1;
}
