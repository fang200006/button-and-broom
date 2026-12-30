// Drawing the rink in perspective: a sheet that narrows to the horizon,
// stones with height, handles and shadows, ice spray and collision sparks,
// plus the scoreboard, control buttons and every overlay. Canvas only, no
// images — the whole look is code the screenshots can prove. The camera
// module owns the projection; everything here draws through it, so the
// chase, house and top-down views share one scene.

import { ENDS_IN_MATCH, SHEET, STONE_RADIUS, STONES_PER_END, TEAMS, VIEW, clamp } from './config.js';
import { VIEW_NAMES, project } from './camera.js';
import { speedOf } from './physics.js';
import {
  easeInOutCubic, easeOutBack, easeOutCubic, easeOutElastic, progress,
} from './anim.js';
import { textures } from './textures.js';
import { drawStonesGL } from './gl-stone.js';
import { drawCrowdFx, drawCrowdStands } from './crowd.js';

// One arena light, high and to the left of the sheet: every shadow in
// the scene falls to the lower right, every highlight sits upper left.
const LIGHT = { x: -0.55, y: -0.83 };

// Previous frame, kept for the camera's motion-blur ghost while the
// framing is travelling between views.
let ghostCanvas = null;

const FONT = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const RING_COLOURS = ['#2f6fd0', '#f4f8fb', '#d63a4a', '#f4f8fb'];

// Team labels depend on the mode: solo you face the rival, two players
// share the sheet as red and blue.
export function teamName(state, team) {
  if (state.mode === '2p') return team === 0 ? 'RED' : 'BLUE';
  return team === 0 ? 'YOU' : 'RIVAL';
}

// Two 2D layers sandwich the WebGL stone layer: `ctx` paints arena,
// sheet and ground shadows under the stones; `over` carries particles,
// broom and every UI element above them.
export function drawGame(ctx, over, state) {
  drawArena(ctx, state);
  drawSheet(ctx, state);
  drawCrowdStands(ctx, state);
  drawTrails(ctx, state);
  if (state.phase === 'aim' || state.phase === 'charging' || state.phase === 'aiWait') {
    drawAim(ctx, state);
  }
  drawRings(ctx, state);
  over.clearRect(0, 0, VIEW.width, VIEW.height);
  drawStones(ctx, over, state);
  drawParticles(over, state);
  drawCrowdFx(over, state);
  if (state.sweeping) drawBroom(over, state);
  drawAtmosphere(over, state);
  drawScoreboard(over, state);
  drawMessageBar(over, state);
  drawButtons(over, state);
  if (state.phase === 'charging' || state.dragging) drawPowerMeter(over, state);
  if (state.phase === 'sliding') drawSweepMeter(over, state);
  if (state.phase === 'aim' || state.phase === 'charging') drawCurlDial(over, state);
  if (state.phase === 'endScore') drawScoreBanner(over, state);
  if (state.phase === 'menu') drawMenu(over, state);
  if (state.paused) drawPaused(over, state);
  if (state.showHelp) drawHelp(over, state);
  if (state.phase === 'gameOver') drawGameOver(over, state);
  // Transition fade (end changes, menu, restart).
  if (state.fade > 0.003) {
    over.fillStyle = `rgba(6,16,28,${(state.fade * 0.85).toFixed(3)})`;
    over.fillRect(0, 0, VIEW.width, VIEW.height);
  }
  // Motion-blur ghost: while the camera framing travels, blend a
  // translucent copy of the previous sheet over this one.
  const ghost = state.camera.ghost ?? 0;
  if (ghost > 0.03 && ghostCanvas) {
    over.save();
    over.globalAlpha = ghost * 0.5;
    over.drawImage(ghostCanvas, 0, 0);
    over.restore();
  }
  if (typeof document !== 'undefined') {
    if (!ghostCanvas) {
      ghostCanvas = document.createElement('canvas');
      ghostCanvas.width = VIEW.width;
      ghostCanvas.height = VIEW.height;
    }
    ghostCanvas.getContext('2d').drawImage(ctx.canvas, 0, 0);
  }
}

function drawRings(ctx, state) {
  const cam = state.camera;
  for (const ring of state.rings ?? []) {
    const t = 1 - ring.life / ring.maxLife;
    const alpha = Math.pow(1 - t, 1.6) * 0.75;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ring.colour;
    ctx.lineWidth = Math.max(1, 4.5 * (1 - t));
    worldCircle(ctx, cam, ring.x, ring.y, ring.r, 2);
    ctx.stroke();
    ctx.restore();
  }
}

// ---------------------------------------------------------------- arena

function drawArena(ctx, state) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  grad.addColorStop(0, '#101f33');
  grad.addColorStop(0.45, '#16283d');
  grad.addColorStop(1, '#0c1726');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  if (state.camera.tilt > 0.05) {
    // Stands and boards behind the far end, fading in with the tilt.
    ctx.save();
    ctx.globalAlpha = state.camera.tilt;
    const horizon = state.camera.horizon;
    ctx.fillStyle = '#1b3049';
    ctx.fillRect(0, horizon - 118, VIEW.width, 118);
    // Crowd speckle.
    let seed = 987654;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    // The crowd does a slow wave; it jumps higher right after a score.
    const excitement = state.uiAge && state.uiAge.banner < 2.2 ? 2.4 : 1;
    for (let i = 0; i < 420; i++) {
      const cx = rand() * VIEW.width;
      const baseY = horizon - 112 + rand() * 96;
      const cy = baseY + Math.sin(state.time * 2.3 + cx * 0.018 + i * 0.37) * 2.6 * excitement;
      ctx.fillStyle = ['#d8e4ef', '#9fb6cc', '#f5b921', '#d63a4a', '#2f6fd0'][i % 5];
      ctx.globalAlpha = state.camera.tilt * (0.25 + rand() * 0.5);
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = state.camera.tilt;
    // Advertising boards along the far end.
    ctx.fillStyle = '#e8eef4';
    ctx.fillRect(0, horizon - 16, VIEW.width, 30);
    // A sheen of light sweeps the boards.
    const sheenX = ((state.time * 130) % (VIEW.width + 420)) - 210;
    const sheen = ctx.createLinearGradient(sheenX - 180, 0, sheenX + 180, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,244,200,0.4)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, horizon - 16, VIEW.width, 30);
    ctx.fillStyle = '#22384f';
    ctx.font = `800 17px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('BUTTON & BROOM', 210, horizon + 5);
    ctx.fillText('GRANITE · GLASS · GRAVITY', VIEW.width / 2, horizon + 5);
    ctx.fillText('SWEEP HARD, AIM TRUE', VIEW.width - 210, horizon + 5);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  ctx.fillStyle = '#e8eef4';
  ctx.font = `700 21px ${FONT}`;
  ctx.fillText('BUTTON & BROOM', 74, 52);
  ctx.font = `500 15px ${FONT}`;
  ctx.fillStyle = '#9fb6cc';
  ctx.fillText('CURLING CLUB · SHEET 1', 74, 76);
}

// ---------------------------------------------------------------- sheet

function poly(ctx, cam, points, close = false) {
  ctx.beginPath();
  points.forEach(([x, y, z = 0], i) => {
    const p = project(cam, x, y, z);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  if (close) ctx.closePath();
}

function worldLine(ctx, cam, x1, y1, x2, y2, segments = 24) {
  ctx.beginPath();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = project(cam, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
}

function worldCircle(ctx, cam, cx, cy, radius, z = 0) {
  ctx.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const p = project(cam, cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, z);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function drawSheet(ctx, state) {
  const cam = state.camera;
  const { left, right, top, bottom } = SHEET;
  const tex = textures();

  // Apron around the sheet, then the ice itself as a perspective quad.
  ctx.fillStyle = '#27435f';
  poly(ctx, cam, [
    [left - 46, top - 40], [right + 46, top - 40],
    [right + 46, bottom + 40], [left - 46, bottom + 40],
  ], true);
  ctx.fill();

  const near = project(cam, left, SHEET.houseY);
  const far = project(cam, right, SHEET.houseY);
  const ice = ctx.createLinearGradient(0, far.y, 0, near.y);
  ice.addColorStop(0, '#c8ddef');
  ice.addColorStop(0.4, '#dcecf6');
  ice.addColorStop(0.75, '#f2f8fc');
  ice.addColorStop(1, '#ddebf5');
  ctx.fillStyle = ice;
  poly(ctx, cam, [[left, top], [right, top], [right, bottom], [left, bottom]], true);
  ctx.fill();

  ctx.save();
  poly(ctx, cam, [[left, top], [right, top], [right, bottom], [left, bottom]], true);
  ctx.clip();

  // Pebbled ice: the pre-rendered grain tile laid in perspective
  // rows — small and dense near the horizon, growing toward the
  // viewer — so the frozen droplets foreshorten like a real sheet.
  if (tex.pebble) {
    if (cam.tilt > 0.05) {
      let rowY = cam.horizon + 6;
      let rowH = 7;
      let row = 0;
      while (rowY < VIEW.height + rowH) {
        const tileW = rowH * 4.4;
        const offset = (row % 2) * tileW * 0.5;
        ctx.globalAlpha = 0.34 + clamp((rowY - cam.horizon) / 420, 0, 1) * 0.3;
        for (let x = -tileW + offset; x < VIEW.width + tileW; x += tileW) {
          ctx.drawImage(tex.pebble, x, rowY, tileW + 2, rowH + 2);
        }
        rowY += rowH;
        rowH *= 1.14;
        row++;
      }
    } else {
      ctx.globalAlpha = 0.5;
      for (let y = 0; y < VIEW.height; y += 128) {
        for (let x = 0; x < VIEW.width; x += 128) {
          ctx.drawImage(tex.pebble, x, y, 130, 130);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // Arena light pooling on the ice: two soft reflection bands running
  // the length of the sheet, brighter where the lamps hang.
  for (const [offset, width, alpha] of [[-150, 190, 0.16], [120, 260, 0.11]]) {
    const p1 = project(cam, left, SHEET.houseY + offset - width / 2);
    const p2 = project(cam, right, SHEET.houseY + offset - width / 2);
    const band = ctx.createLinearGradient(0, p1.y - width * 0.3, 0, p1.y + width * 0.3);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, `rgba(255,252,240,${alpha})`);
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    poly(ctx, cam, [
      [left, SHEET.houseY + offset - width / 2],
      [right, SHEET.houseY + offset - width / 2],
      [right, SHEET.houseY + offset + width / 2],
      [left, SHEET.houseY + offset + width / 2],
    ], true);
    ctx.fill();
    void p2;
  }

  // Light flowing slowly down the ice.
  const flow = ((state.time * 46) % 1500) - 200;
  const sheenGrad = ctx.createLinearGradient(flow - 260, 0, flow + 260, 0);
  sheenGrad.addColorStop(0, 'rgba(255,255,255,0)');
  sheenGrad.addColorStop(0.5, 'rgba(255,255,255,0.10)');
  sheenGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  // Lane lines converging toward the house, painted under the ice so
  // they sit slightly soft beneath the pebble.
  ctx.strokeStyle = 'rgba(70,110,150,0.4)';
  ctx.lineWidth = 2;
  worldLine(ctx, cam, left, SHEET.houseY, right, SHEET.houseY);
  ctx.strokeStyle = 'rgba(70,110,150,0.22)';
  for (const dy of [-190, -95, 95, 190]) {
    worldLine(ctx, cam, left, SHEET.houseY + dy, right, SHEET.houseY + dy);
  }
  ctx.strokeStyle = 'rgba(70,110,150,0.3)';
  for (let x = 285; x < right; x += 100) {
    worldLine(ctx, cam, x, top + 8, x, top + 30, 2);
    worldLine(ctx, cam, x, bottom - 30, x, bottom - 8, 2);
  }

  drawHouse(ctx, state);

  // Hack: a rubber foothold with a raised lip, shadowed to the right.
  ctx.fillStyle = 'rgba(30,55,80,0.35)';
  poly(ctx, cam, [
    [SHEET.hackX - 26, SHEET.houseY - 8], [SHEET.hackX + 10, SHEET.houseY - 8],
    [SHEET.hackX + 10, SHEET.houseY + 16], [SHEET.hackX - 26, SHEET.houseY + 16],
  ], true);
  ctx.fill();
  ctx.fillStyle = '#33475c';
  poly(ctx, cam, [
    [SHEET.hackX - 30, SHEET.houseY - 12], [SHEET.hackX + 4, SHEET.houseY - 12],
    [SHEET.hackX + 4, SHEET.houseY + 12], [SHEET.hackX - 30, SHEET.houseY + 12],
  ], true);
  ctx.fill();
  ctx.strokeStyle = 'rgba(220,235,248,0.5)';
  ctx.lineWidth = 1.6;
  worldLine(ctx, cam, SHEET.hackX - 30, SHEET.houseY - 12, SHEET.hackX + 4, SHEET.houseY - 12, 2);

  // Hog line: painted red under the ice, worn brighter in the middle
  // where every stone crosses.
  ctx.strokeStyle = '#c23b4e';
  ctx.lineWidth = Math.max(2, 5 * project(cam, SHEET.hogX, SHEET.houseY).s);
  worldLine(ctx, cam, SHEET.hogX, top, SHEET.hogX, bottom);
  ctx.strokeStyle = 'rgba(255,150,160,0.5)';
  ctx.lineWidth = Math.max(1, 2 * project(cam, SHEET.hogX, SHEET.houseY).s);
  worldLine(ctx, cam, SHEET.hogX, SHEET.houseY - 90, SHEET.hogX, SHEET.houseY + 90);
  const hogLabel = project(cam, SHEET.hogX, top + 26);
  ctx.fillStyle = '#c23b4e';
  ctx.font = `700 ${clamp(13 * hogLabel.s, 10, 16)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('HOG LINE', clamp(hogLabel.x, 80, VIEW.width - 80), hogLabel.y);
  ctx.textAlign = 'left';

  drawBrushMarks(ctx, state);
  ctx.restore();

  drawBoards(ctx, state);
}

// Side boards with thickness: a lit top edge, a shaded inner face and
// posts, so the sheet sits in a rink instead of floating on a card.
function drawBoards(ctx, state) {
  const cam = state.camera;
  if (cam.tilt < 0.04) return;
  const { left, right, top, bottom } = SHEET;
  const h = 13;
  for (const edgeY of [top, bottom]) {
    const outward = edgeY === top ? -1 : 1;
    // Inner face.
    ctx.fillStyle = edgeY === top ? '#dfe9f2' : '#b9cbdd';
    poly(ctx, cam, [
      [left - 8, edgeY], [right + 8, edgeY],
      [right + 8, edgeY, h], [left - 8, edgeY, h],
    ], true);
    ctx.fill();
    // Top cap catching the light.
    ctx.fillStyle = '#f4f8fc';
    poly(ctx, cam, [
      [left - 8, edgeY, h], [right + 8, edgeY, h],
      [right + 8, edgeY + outward * 9, h], [left - 8, edgeY + outward * 9, h],
    ], true);
    ctx.fill();
    // Shadow the board throws onto the ice, away from the light.
    if (edgeY === top) {
      ctx.fillStyle = 'rgba(40,70,105,0.16)';
      poly(ctx, cam, [
        [left, edgeY], [right, edgeY],
        [right, edgeY + 26], [left, edgeY + 26],
      ], true);
      ctx.fill();
    }
    // Posts.
    ctx.fillStyle = 'rgba(70,100,135,0.55)';
    for (let x = left + 60; x < right; x += 190) {
      poly(ctx, cam, [
        [x, edgeY], [x + 7, edgeY], [x + 7, edgeY, h], [x, edgeY, h],
      ], true);
      ctx.fill();
    }
  }
}

function drawHouse(ctx, state) {
  const cam = state.camera;
  const tex = textures();
  SHEET.rings.forEach((radius, i) => {
    ctx.fillStyle = RING_COLOURS[i];
    worldCircle(ctx, cam, SHEET.houseX, SHEET.houseY, radius);
    ctx.fill();
    // Paint under ice: pebble grain over the colour, a worn pale edge
    // where stones have polished the paint, and a soft inner shade so
    // the ring sits in the sheet rather than on it.
    ctx.save();
    worldCircle(ctx, cam, SHEET.houseX, SHEET.houseY, radius);
    ctx.clip();
    if (tex.pebble) {
      const c = project(cam, SHEET.houseX, SHEET.houseY);
      const rr = radius * c.s * 1.15;
      ctx.globalAlpha = 0.5;
      ctx.drawImage(tex.pebble, c.x - rr, c.y - rr, rr * 2, rr * 2);
      ctx.globalAlpha = 1;
    }
    const shade = ctx.createLinearGradient(
      project(cam, SHEET.houseX - radius, SHEET.houseY).x, 0,
      project(cam, SHEET.houseX + radius, SHEET.houseY).x, 0,
    );
    shade.addColorStop(0, 'rgba(255,255,255,0.14)');
    shade.addColorStop(0.55, 'rgba(255,255,255,0)');
    shade.addColorStop(1, 'rgba(30,60,95,0.16)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.restore();
    ctx.strokeStyle = 'rgba(245,250,253,0.65)';
    ctx.lineWidth = Math.max(1, 2.2 * project(cam, SHEET.houseX, SHEET.houseY).s);
    worldCircle(ctx, cam, SHEET.houseX, SHEET.houseY, radius - 1.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(40,70,100,0.3)';
    ctx.lineWidth = 1.2;
    worldCircle(ctx, cam, SHEET.houseX, SHEET.houseY, radius);
    ctx.stroke();
  });
  ctx.fillStyle = '#22384f';
  worldCircle(ctx, cam, SHEET.houseX, SHEET.houseY, 5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,110,150,0.45)';
  ctx.lineWidth = 2;
  worldLine(ctx, cam, SHEET.houseX, SHEET.top, SHEET.houseX, SHEET.bottom);
  worldLine(ctx, cam, SHEET.houseX - SHEET.rings[0], SHEET.houseY, SHEET.houseX + SHEET.rings[0], SHEET.houseY);
  if (state.countingIds && state.countingIds.size > 0) {
    // Two breathing gold rings, dash slowly rotating.
    for (let ring = 0; ring < 2; ring++) {
      const breathe = Math.sin(state.time * 2.6 - ring * 1.1) * 4;
      ctx.strokeStyle = ring === 0 ? '#f5b921' : 'rgba(245,185,33,0.45)';
      ctx.lineWidth = ring === 0 ? 4 : 2.5;
      ctx.setLineDash([12, 9]);
      ctx.lineDashOffset = -state.time * 26 * (ring === 0 ? 1 : -0.6);
      worldCircle(ctx, cam, SHEET.houseX, SHEET.houseY, SHEET.rings[0] + 12 + ring * 13 + breathe);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
}

function drawBrushMarks(ctx, state) {
  const cam = state.camera;
  for (const mark of state.brushMarks) {
    const a = project(cam, mark.x1, mark.y1);
    const b = project(cam, mark.x2, mark.y2);
    const fade = easeOutCubic(clamp(mark.life, 0, 1));
    const power = mark.power ?? 0.5;
    ctx.lineCap = 'round';
    // Polished band: wider and brighter where the sweep was harder.
    ctx.globalAlpha = fade * (0.10 + power * 0.20);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, (6 + power * 6) * a.s);
    line(ctx, a.x, a.y, b.x, b.y);
    // Gloss streak travelling along the band.
    const gloss = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    gloss.addColorStop(0, 'rgba(160,210,245,0)');
    gloss.addColorStop(0.5, 'rgba(190,228,255,0.85)');
    gloss.addColorStop(1, 'rgba(160,210,245,0)');
    ctx.globalAlpha = fade * 0.35;
    ctx.strokeStyle = gloss;
    ctx.lineWidth = Math.max(1, 4.5 * a.s);
    line(ctx, a.x, a.y + 3 * a.s, b.x, b.y + 3 * a.s);
  }
  ctx.globalAlpha = 1;
}

function drawTrails(ctx, state) {
  const cam = state.camera;
  ctx.lineCap = 'round';
  for (const stone of state.stones) {
    if (stone.removed || stone.trail.length < 2) continue;
    // The running band polishes a real track into the pebble: a pale
    // worn groove with two bright scratch edges where the band's rim
    // bites, lingering long after the stone has passed and only
    // slowly frosting back over.
    for (let i = 1; i < stone.trail.length; i++) {
      const prev = stone.trail[i - 1];
      const point = stone.trail[i];
      const age = point.age ?? 0;
      const fade = Math.pow(clamp(1 - age / 5.5, 0, 1), 1.35);
      if (fade <= 0.01) continue;
      const dx = point.x - prev.x;
      const dy = point.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const a = project(cam, prev.x, prev.y);
      const b = project(cam, point.x, point.y);
      // Polished groove.
      ctx.globalAlpha = fade * 0.17;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, 10 * b.s);
      line(ctx, a.x, a.y, b.x, b.y);
      // Darker compacted centre where the band pressed hardest.
      ctx.globalAlpha = fade * 0.16;
      ctx.strokeStyle = '#7fa6c4';
      ctx.lineWidth = Math.max(1, 5.5 * b.s);
      line(ctx, a.x, a.y, b.x, b.y);
      // Scratch edges, offset to the band's rim on both sides.
      for (const side of [-1, 1]) {
        const off = 6.5 * side;
        const a2 = project(cam, prev.x + nx * off, prev.y + ny * off);
        const b2 = project(cam, point.x + nx * off, point.y + ny * off);
        ctx.globalAlpha = fade * 0.55;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.7, 1.5 * b.s);
        line(ctx, a2.x, a2.y, b2.x, b2.y);
      }
    }
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- aim

function drawAim(ctx, state) {
  const cam = state.camera;
  const preview = state.preview;
  if (!preview) return;
  // Predicted trajectory: dots that shrink toward the house, with a
  // landing ring where the stone would come to rest.
  preview.points.forEach((point, i) => {
    const p = project(cam, point.x, point.y);
    if (p.x < -30 || p.x > VIEW.width + 30 || p.y > VIEW.height + 30) return;
    // A pulse of light runs down the dotted line toward the house.
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 6 - i * 0.55);
    ctx.globalAlpha = clamp((0.5 + pulse * 0.5) * (0.9 - i * 0.011), 0.12, 0.95);
    ctx.fillStyle = i % 6 === 0 ? '#f5b921' : '#22384f';
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.6, (3.6 + pulse * 1.7) * p.s), 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
  if (!preview.rest.removed) {
    const ringPulse = Math.sin(state.time * 4.2) * 2.4;
    ctx.strokeStyle = TEAMS[state.turn].colour;
    ctx.lineWidth = 3;
    ctx.setLineDash([9, 7]);
    ctx.lineDashOffset = -state.time * 30;
    worldCircle(ctx, cam, preview.rest.x, preview.rest.y, STONE_RADIUS + 6 + ringPulse);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    const rest = project(cam, preview.rest.x, preview.rest.y, 34);
    ctx.fillStyle = '#22384f';
    ctx.font = `800 ${Math.max(11, 15 * rest.s)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('▼ REST', rest.x, rest.y);
    ctx.textAlign = 'left';
  }
  // Drag-to-throw feedback: the slingshot band and pull strength.
  if (state.dragging && state.dragStart) {
    ctx.strokeStyle = '#f5b921';
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 6]);
    line(ctx, state.dragStart.x, state.dragStart.y, state.mouse.x, state.mouse.y);
    ctx.setLineDash([]);
    ctx.fillStyle = '#f5b921';
    ctx.beginPath();
    ctx.arc(state.dragStart.x, state.dragStart.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `800 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      `RELEASE TO THROW · ${weightName(state.charge)}`,
      state.mouse.x,
      state.mouse.y - 22,
    );
    ctx.textAlign = 'left';
  }
}

// ---------------------------------------------------------------- stones

function drawStones(ctx, over, state) {
  const cam = state.camera;
  const all = state.stones.filter((s) => !s.removed);
  if (state.phase === 'aim' || state.phase === 'charging' || state.phase === 'menu') {
    all.push(state.deliveryStone);
  }
  // Far stones first so near ones overlap them in perspective.
  const sorted = [...all].sort((a, b) => b.x - a.x);
  // Ice reflections and contact shadows first, as one ground pass.
  for (const stone of sorted) drawStoneGround(ctx, stone, state);
  // True 3D stones via WebGL when available; the painted stone below
  // remains the fallback. Either way the gold counting ring is 2D.
  if (drawStonesGL(ctx, state, sorted)) {
    for (const stone of sorted) drawCountingRing(over, stone, state);
    return;
  }
  for (const stone of sorted) {
    // Motion blur: a fast stone leaves layered after-images along its
    // recent path, each fainter and flatter than the last.
    const speed = speedOf(stone);
    if (speed > 170 && stone.trail.length > 4) {
      const ghosts = Math.min(4, Math.floor(speed / 90));
      for (let g = ghosts; g >= 1; g--) {
        const idx = stone.trail.length - 1 - g * 2;
        if (idx < 0) continue;
        const point = stone.trail[idx];
        ctx.save();
        ctx.globalAlpha = 0.10 * (1 - g / (ghosts + 1)) * clamp(speed / 340, 0, 1);
        drawStoneBody(ctx, stone, state, project(cam, point.x, point.y), true);
        ctx.restore();
      }
    }
    drawStone(ctx, stone, state);
  }
}

// What the ice shows under a stone: a blurred mirror image smeared
// toward the viewer, then the contact shadow that anchors it — dark
// and tight at rest, stretched and softer at speed.
function drawStoneGround(ctx, stone, state) {
  const cam = state.camera;
  const team = TEAMS[stone.team];
  const base = project(cam, stone.x, stone.y);
  const r = STONE_RADIUS * base.s;
  if (base.x < -120 || base.x > VIEW.width + 120 || base.y < -60 || base.y > VIEW.height + 140) return;
  const squash = 1 - cam.tilt * 0.42;
  const speed = speedOf(stone);

  if (cam.tilt > 0.08) {
    // Reflection: granite grey with the team colour bleeding through,
    // fading down-ice like a real polished sheet.
    const reflH = r * (1.5 + cam.tilt * 1.1);
    const grad = ctx.createLinearGradient(0, base.y, 0, base.y + reflH);
    grad.addColorStop(0, 'rgba(80,100,120,0.42)');
    grad.addColorStop(0.35, 'rgba(120,140,160,0.16)');
    grad.addColorStop(1, 'rgba(140,165,190,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(base.x, base.y + reflH * 0.32, r * 0.96, reflH * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = team.colour;
    ctx.beginPath();
    ctx.ellipse(base.x, base.y + reflH * 0.22, r * 0.52, reflH * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Contact shadow, offset away from the arena light.
  const stretch = 1 + clamp(speed / 420, 0, 1) * 0.55;
  const shadow = ctx.createRadialGradient(
    base.x - LIGHT.x * r * 0.22, base.y - LIGHT.y * r * 0.1, r * 0.15,
    base.x - LIGHT.x * r * 0.22, base.y - LIGHT.y * r * 0.1, r * 1.28 * stretch,
  );
  shadow.addColorStop(0, 'rgba(18,38,60,0.52)');
  shadow.addColorStop(0.62, 'rgba(24,48,74,0.30)');
  shadow.addColorStop(1, 'rgba(24,48,74,0)');
  ctx.save();
  ctx.translate(base.x - LIGHT.x * r * 0.22, base.y - LIGHT.y * r * 0.1);
  ctx.scale(1, squash * 0.92);
  ctx.translate(-(base.x - LIGHT.x * r * 0.22), -(base.y - LIGHT.y * r * 0.1));
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.arc(base.x - LIGHT.x * r * 0.22, base.y - LIGHT.y * r * 0.1, r * 1.28 * stretch, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Ambient occlusion: the darkest ring right where granite meets ice.
  ctx.strokeStyle = 'rgba(16,34,54,0.4)';
  ctx.lineWidth = Math.max(1.2, 3 * base.s);
  ctx.beginPath();
  ctx.ellipse(base.x, base.y + r * squash * 0.55, r * 0.94, r * squash * 0.5, 0, 0.12, Math.PI - 0.12);
  ctx.stroke();
}

export function drawStone(ctx, stone, state) {
  const cam = state.camera;
  const team = TEAMS[stone.team];
  const base = project(cam, stone.x, stone.y);
  // Impact dent and settle sink, applied as a squash around the base.
  // The delivery stone also stretches as the drag/charge builds.
  const isDelivery = state && (state.phase === 'aim' || state.phase === 'charging') &&
    !state.stones.includes(stone);
  let squashAmt = stone.squash ?? 0;
  if (isDelivery && state.phase === 'charging') {
    squashAmt = Math.max(squashAmt, (state.chargeDisplay ?? 0) * 0.55);
  }
  const settleAmt = Math.sin(clamp(stone.settle ?? 0, 0, 1) * Math.PI);
  if (squashAmt > 0.01 || settleAmt > 0.01) {
    ctx.save();
    ctx.translate(base.x, base.y);
    ctx.rotate(stone.squashAngle ?? 0);
    ctx.scale(1 + squashAmt * 0.16, 1 - squashAmt * 0.13 - settleAmt * 0.05);
    ctx.rotate(-(stone.squashAngle ?? 0));
    ctx.translate(-base.x, -base.y + settleAmt * 2.2 * base.s);
    drawStoneBody(ctx, stone, state, base);
    ctx.restore();
    return;
  }
  drawStoneBody(ctx, stone, state, base);
}

function drawStoneBody(ctx, stone, state, base, ghost = false) {
  const cam = state.camera;
  const team = TEAMS[stone.team];
  const tex = textures();
  const r = STONE_RADIUS * base.s;
  if (base.x < -110 || base.x > VIEW.width + 110 || base.y < -110 || base.y > VIEW.height + 140) return;
  const squash = 1 - cam.tilt * 0.42; // ellipse flattening in perspective
  const height = 18 * base.s * cam.tilt + 2; // visible side wall
  const speed = speedOf(stone);
  // Pebble vibration: a running stone buzzes over the frozen droplets,
  // harder the faster it travels, settling as it slows.
  const buzz = ghost ? 0 : Math.sin((state?.time ?? 0) * 57 + stone.id * 2.7) *
    clamp(speed / 300, 0, 1) * 0.85 * base.s;
  const by = base.y + buzz;
  const topY = by - height;
  // Per-stone texture offset so no two stones share a grain pattern.
  const grainX = (stone.id * 67) % 140;
  const grainY = (stone.id * 113) % 140;

  // ---- side wall: granite cylinder ----
  if (height > 2.5) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(base.x, by, r, r * squash, 0, 0, Math.PI);
    ctx.lineTo(base.x - r, topY);
    ctx.ellipse(base.x, topY, r, r * squash, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.clip();
    if (tex.graniteWall && !ghost) {
      ctx.drawImage(tex.graniteWall, grainX, grainY, 150, 90,
        base.x - r, topY - r * squash, r * 2, height + r * squash * 2);
    } else {
      ctx.fillStyle = '#626d78';
      ctx.fillRect(base.x - r, topY - r, r * 2, height + r * 2);
    }
    // Cylindrical shading: dark at both silhouette edges, a broad lit
    // band left of centre where the arena light strikes, then falloff.
    const cyl = ctx.createLinearGradient(base.x - r, 0, base.x + r, 0);
    cyl.addColorStop(0, 'rgba(10,16,24,0.5)');
    cyl.addColorStop(0.22, 'rgba(10,16,24,0.18)');
    cyl.addColorStop(0.42, 'rgba(255,255,255,0.20)');
    cyl.addColorStop(0.58, 'rgba(255,255,255,0.02)');
    cyl.addColorStop(0.82, 'rgba(10,16,24,0.34)');
    cyl.addColorStop(1, 'rgba(8,12,20,0.54)');
    ctx.fillStyle = cyl;
    ctx.fillRect(base.x - r, topY - r, r * 2, height + r * 2);
    // Vertical falloff: the wall darkens toward the ice.
    const vfall = ctx.createLinearGradient(0, topY, 0, by + r * squash);
    vfall.addColorStop(0, 'rgba(255,255,255,0.10)');
    vfall.addColorStop(0.55, 'rgba(0,0,0,0)');
    vfall.addColorStop(1, 'rgba(8,14,22,0.42)');
    ctx.fillStyle = vfall;
    ctx.fillRect(base.x - r, topY - r, r * 2, height + r * 2);
    ctx.restore();

    // Running band: the polished dark ring that actually rides the
    // pebble, with a bright wear line along its lower edge.
    ctx.strokeStyle = 'rgba(26,34,44,0.85)';
    ctx.lineWidth = Math.max(1.6, 4.6 * base.s);
    ctx.beginPath();
    ctx.ellipse(base.x, by - height * 0.16, r * 0.985, r * squash * 0.985, 0, 0.1, Math.PI - 0.1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(235,245,252,0.75)';
    ctx.lineWidth = Math.max(0.8, 1.7 * base.s);
    ctx.beginPath();
    ctx.ellipse(base.x, by - height * 0.16 + 2.6 * base.s, r * 0.97, r * squash * 0.97, 0, 0.35, Math.PI - 0.35);
    ctx.stroke();
    // Upper bevel highlight where wall meets top face.
    ctx.strokeStyle = 'rgba(240,248,253,0.65)';
    ctx.lineWidth = Math.max(0.8, 1.8 * base.s);
    ctx.beginPath();
    ctx.ellipse(base.x, topY, r * 0.995, r * squash * 0.995, 0, 0.25, Math.PI - 0.25);
    ctx.stroke();
  }

  // ---- top face: lighter granite, dished toward the handle ----
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(base.x, topY, r, r * squash, 0, 0, Math.PI * 2);
  ctx.clip();
  if (tex.graniteTop && !ghost) {
    ctx.drawImage(tex.graniteTop, grainY, grainX, 150, 150,
      base.x - r, topY - r * squash, r * 2, r * squash * 2);
  } else {
    ctx.fillStyle = '#8b96a1';
    ctx.fillRect(base.x - r, topY - r, r * 2, r * 2);
  }
  // Dome shading: lit upper-left, falling to the rim.
  const dome = ctx.createRadialGradient(
    base.x + LIGHT.x * r * 0.42, topY + LIGHT.y * r * squash * 0.42, r * 0.1,
    base.x, topY, r * 1.08,
  );
  dome.addColorStop(0, 'rgba(255,255,255,0.34)');
  dome.addColorStop(0.5, 'rgba(255,255,255,0.04)');
  dome.addColorStop(0.85, 'rgba(16,26,38,0.20)');
  dome.addColorStop(1, 'rgba(10,18,28,0.46)');
  ctx.fillStyle = dome;
  ctx.fillRect(base.x - r, topY - r, r * 2, r * 2);
  ctx.restore();
  ctx.strokeStyle = 'rgba(18,30,44,0.6)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(base.x, topY, r, r * squash, 0, 0, Math.PI * 2);
  ctx.stroke();

  // ---- team disc, recessed into the top ----
  const discR = r * 0.64;
  const discY = topY - 1.5 * base.s;
  ctx.fillStyle = 'rgba(14,24,36,0.45)';
  ctx.beginPath();
  ctx.ellipse(base.x, discY + 2.2 * base.s, discR * 1.04, discR * squash * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();
  const disc = ctx.createRadialGradient(
    base.x + LIGHT.x * discR * 0.5, discY + LIGHT.y * discR * squash * 0.5, 1,
    base.x, discY, discR * 1.05,
  );
  disc.addColorStop(0, team.colour);
  disc.addColorStop(0.55, team.dark);
  disc.addColorStop(1, team.dark);
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.ellipse(base.x, discY, discR, discR * squash, 0, 0, Math.PI * 2);
  ctx.fill();
  // Gloss sweep across the disc.
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(base.x, discY, discR, discR * squash, 0, 0, Math.PI * 2);
  ctx.clip();
  const gloss = ctx.createLinearGradient(base.x - discR, discY - discR, base.x + discR * 0.4, discY + discR);
  gloss.addColorStop(0, 'rgba(255,255,255,0.42)');
  gloss.addColorStop(0.45, 'rgba(255,255,255,0.05)');
  gloss.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = gloss;
  ctx.fillRect(base.x - discR, discY - discR, discR * 2, discR * 2);
  ctx.restore();

  // ---- handle: steel gooseneck posts and a turned grip ----
  const turn = stone.id * 0.7 + (state ? stone.rotation ?? 0 : 0);
  const gripHalf = discR * 0.74;
  const postH = (6 * cam.tilt + 1.2) * base.s;
  const gripY = discY - postH;
  const endA = {
    x: base.x - Math.cos(turn) * gripHalf,
    y: discY - Math.sin(turn) * gripHalf * squash,
  };
  const endB = {
    x: base.x + Math.cos(turn) * gripHalf,
    y: discY + Math.sin(turn) * gripHalf * squash,
  };
  // Handle shadow cast onto the disc, away from the light.
  ctx.strokeStyle = 'rgba(12,22,34,0.4)';
  ctx.lineWidth = Math.max(1.6, 3.6 * base.s);
  ctx.lineCap = 'round';
  line(ctx,
    endA.x - LIGHT.x * 5 * base.s, endA.y - LIGHT.y * 3.4 * base.s + 2 * base.s,
    endB.x - LIGHT.x * 5 * base.s, endB.y - LIGHT.y * 3.4 * base.s + 2 * base.s);
  // Posts: short steel cylinders with a lit edge.
  for (const end of [endA, endB]) {
    const postGrad = ctx.createLinearGradient(end.x - 3 * base.s, 0, end.x + 3 * base.s, 0);
    postGrad.addColorStop(0, '#39434e');
    postGrad.addColorStop(0.4, '#c7d2dc');
    postGrad.addColorStop(0.65, '#7e8b97');
    postGrad.addColorStop(1, '#2c343e');
    ctx.strokeStyle = postGrad;
    ctx.lineWidth = Math.max(1.6, 3.4 * base.s);
    line(ctx, end.x, end.y, end.x, end.y - postH);
    ctx.fillStyle = '#202933';
    ctx.beginPath();
    ctx.ellipse(end.x, end.y, 2.7 * base.s, 2.7 * base.s * squash, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Grip bar: team-coloured cylinder, highlight along its top.
  const gripGrad = ctx.createLinearGradient(0, gripY - 5 * base.s, 0, gripY + 6 * base.s);
  gripGrad.addColorStop(0, team.light);
  gripGrad.addColorStop(0.38, team.colour);
  gripGrad.addColorStop(1, team.dark);
  ctx.strokeStyle = gripGrad;
  ctx.lineWidth = Math.max(2.2, 5.4 * base.s);
  line(ctx, endA.x, endA.y - postH, endB.x, endB.y - postH);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(1, 2.2 * base.s);
  line(ctx, endA.x, endA.y - postH - 1.9 * base.s, endB.x, endB.y - postH - 1.9 * base.s);
  // Rounded grip ends.
  for (const end of [endA, endB]) {
    const cap = ctx.createRadialGradient(
      end.x - 1.6 * base.s, end.y - postH - 1.6 * base.s, 0.5,
      end.x, end.y - postH, 5 * base.s,
    );
    cap.addColorStop(0, team.light);
    cap.addColorStop(1, team.dark);
    ctx.fillStyle = cap;
    ctx.beginPath();
    ctx.arc(end.x, end.y - postH, Math.max(1.4, 2.7 * base.s), 0, Math.PI * 2);
    ctx.fill();
  }

  if (!ghost) drawCountingRing(ctx, stone, state);
}

// Gold ring around the stones that are counting right now.
function drawCountingRing(ctx, stone, state) {
  if (!state || !state.countingIds || !state.countingIds.has(stone.id)) return;
  const cam = state.camera;
  const base = project(cam, stone.x, stone.y);
  const r = STONE_RADIUS * base.s;
  const squash = 1 - cam.tilt * 0.42;
  const topY = base.y - (15.5 * base.s * cam.tilt + 2);
  const pulse = 4.5 + Math.sin(state.time * 3.4 + stone.id) * 2.2;
  ctx.strokeStyle = '#f5b921';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.ellipse(base.x, topY, r + pulse * base.s, (r + pulse * base.s) * squash, 0, 0, Math.PI * 2);
  ctx.stroke();
}

function drawBroom(ctx, state) {
  const intensity = state.sweepDisplay ?? state.sweepPower ?? 0.5;
  const broom = state.broom ?? { x: state.mouse.x, y: state.mouse.y, angle: -0.5, phase: 0 };
  // The head swings on its phase; bristles bend behind the swing.
  const swing = Math.sin(broom.phase) * (16 + intensity * 30);
  const x = broom.x + swing;
  const y = broom.y + Math.abs(Math.cos(broom.phase)) * 4;
  // Broom shadow on the ice, thrown away from the arena light.
  ctx.save();
  ctx.translate(x - LIGHT.x * 26, y + 16);
  ctx.rotate(broom.angle);
  ctx.fillStyle = 'rgba(24,48,74,0.30)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 40, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(24,48,74,0.22)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  line(ctx, 0, 0, -LIGHT.x * 60, -64);
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(broom.angle);
  ctx.strokeStyle = '#7a4b21';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  line(ctx, 0, -78, 0, 0);
  ctx.fillStyle = intensity > 0.75 ? '#ffcf3f' : '#f5b921';
  roundRect(ctx, -32, 0, 64, 18, 6);
  ctx.fill();
  ctx.strokeStyle = '#c98d12';
  ctx.lineWidth = 2;
  const bend = -Math.cos(broom.phase) * (3 + intensity * 7);
  for (let i = -26; i <= 26; i += 7) line(ctx, i, 4, i + bend, 16);
  ctx.restore();
  if (intensity > 0.6) {
    const pop = 1 + (intensity - 0.6) * 0.55 + Math.sin(state.time * 14) * 0.04;
    ctx.save();
    ctx.translate(x, y - 96);
    ctx.scale(pop, pop);
    ctx.fillStyle = '#22384f';
    ctx.font = `800 17px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(intensity > 0.88 ? 'HARD!!' : 'HARD!', 0, 0);
    ctx.restore();
    ctx.textAlign = 'left';
  }
}

function drawParticles(ctx, state) {
  const cam = state.camera;
  const tex = textures();
  // Layered back to front: mist, ice spray and shards, sparks, confetti.
  const order = { mist: 0, ice: 1, shard: 1, streak: 1, spark: 2, confetti: 3 };
  const sorted = [...(state.particles ?? [])].sort(
    (a, b) => (order[a.kind] ?? 1) - (order[b.kind] ?? 1),
  );
  for (const p of sorted) {
    const pos = project(cam, p.x, p.y, p.z ?? 0);
    if (pos.x < -80 || pos.x > VIEW.width + 80 || pos.y < -80 || pos.y > VIEW.height + 80) continue;
    const lifeT = clamp(p.life / p.maxLife, 0, 1);
    // Fade in fast, out slow — spray appears, then settles away.
    const alpha = clamp((1 - lifeT) * 6, 0, 1) * Math.pow(lifeT, 0.55);
    // Ground shadow: every airborne grain casts one, shrinking and
    // sharpening as it falls to the ice.
    if ((p.z ?? 0) > 2 && p.kind !== 'mist' && p.kind !== 'streak') {
      const ground = project(cam, p.x - LIGHT.x * (p.z ?? 0) * 0.35, p.y - LIGHT.y * (p.z ?? 0) * 0.2);
      const hT = clamp(1 - (p.z ?? 0) / 90, 0.25, 1);
      ctx.globalAlpha = alpha * 0.3 * hT;
      ctx.fillStyle = '#27435f';
      ctx.beginPath();
      ctx.ellipse(ground.x, ground.y, Math.max(0.8, p.size * ground.s * (1.7 - hT * 0.7)),
        Math.max(0.5, p.size * ground.s * 0.5), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = alpha;
    if (p.kind === 'mist') {
      // Ice fog: soft pre-rendered puffs that grow and thin as they
      // drift, overlapping into a low cloud rather than white dots.
      const grow = 1.9 - lifeT * 0.9;
      const r = Math.max(4, p.size * pos.s * grow);
      ctx.globalAlpha = alpha * 0.34;
      if (tex.mist) {
        ctx.drawImage(tex.mist, pos.x - r, pos.y - r * 0.72, r * 2, r * 1.44);
      } else {
        const puff = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, r);
        puff.addColorStop(0, 'rgba(255,255,255,0.4)');
        puff.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = puff;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (p.kind === 'shard') {
      // A tumbling chip of ice: angular polygon, one face lit, one in
      // shade, flashing as it turns through the light.
      const size = Math.max(1.2, p.size * pos.s);
      const flash = 0.55 + 0.45 * Math.sin((p.rot ?? 0) * 2.3 + (p.seed ?? 0));
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(p.rot ?? 0);
      ctx.fillStyle = `rgba(196,226,246,${0.34 + flash * 0.3})`;
      ctx.beginPath();
      ctx.moveTo(-size, size * 0.55);
      ctx.lineTo(-size * 0.25, -size * 0.95);
      ctx.lineTo(size * 1.05, -size * 0.2);
      ctx.lineTo(size * 0.45, size * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${0.22 + flash * 0.4})`;
      ctx.beginPath();
      ctx.moveTo(-size * 0.25, -size * 0.95);
      ctx.lineTo(size * 1.05, -size * 0.2);
      ctx.lineTo(0, size * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (p.kind === 'spark' || p.kind === 'streak') {
      ctx.strokeStyle = p.colour;
      ctx.lineWidth = Math.max(1, 1.8 * pos.s);
      ctx.lineCap = 'round';
      line(ctx, pos.x - p.vx * 0.035 * pos.s, pos.y - p.vy * 0.035 * pos.s, pos.x, pos.y);
    } else if (p.kind === 'confetti') {
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(p.rot ?? 0);
      const flip = Math.abs(Math.sin((p.flutter ?? 0) * 1.7));
      ctx.fillStyle = p.colour;
      const w = Math.max(1.4, p.size * 2.2 * pos.s);
      const h = Math.max(1, p.size * 1.3 * pos.s * (0.25 + flip * 0.75));
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    } else {
      // Ice grain: a shaded body with a twinkling crystal highlight
      // that blinks as the grain tumbles.
      const r = Math.max(0.7, p.size * pos.s);
      ctx.fillStyle = 'rgba(205,231,248,0.95)';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
      ctx.fill();
      const twinkle = Math.pow(0.5 + 0.5 * Math.sin(state.time * 17 + (p.seed ?? 0) * 9), 3);
      if (twinkle > 0.25) {
        ctx.globalAlpha = alpha * twinkle;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pos.x - r * 0.35, pos.y - r * 0.4, Math.max(0.5, r * 0.55), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 0.8;
        const sp = r * (1.6 + twinkle * 1.6);
        line(ctx, pos.x - sp, pos.y - r * 0.4, pos.x + sp, pos.y - r * 0.4);
        line(ctx, pos.x, pos.y - r * 0.4 - sp * 0.7, pos.x, pos.y - r * 0.4 + sp * 0.7);
      }
    }
  }
  ctx.globalAlpha = 1;
}

// Depth and light falloff over the scene (under the HUD): the far end
// cools and desaturates into the arena haze, corners vignette down.
function drawAtmosphere(ctx, state) {
  const cam = state.camera;
  if (cam.tilt > 0.05) {
    const haze = ctx.createLinearGradient(0, cam.horizon - 30, 0, cam.horizon + 190);
    haze.addColorStop(0, `rgba(148,178,205,${0.20 * cam.tilt})`);
    haze.addColorStop(1, 'rgba(148,178,205,0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, cam.horizon - 30, VIEW.width, 220);
  }
  const vig = ctx.createRadialGradient(
    VIEW.width / 2, VIEW.height * 0.46, VIEW.height * 0.42,
    VIEW.width / 2, VIEW.height * 0.52, VIEW.width * 0.72,
  );
  vig.addColorStop(0, 'rgba(4,12,22,0)');
  vig.addColorStop(1, 'rgba(4,12,22,0.30)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
}

// ---------------------------------------------------------------- HUD

function drawScoreboard(ctx, state) {
  const x = 70;
  const y = 662;
  ctx.fillStyle = 'rgba(10,24,40,0.9)';
  roundRect(ctx, x, y, 1140, 46, 10);
  ctx.fill();
  ctx.strokeStyle = '#33506e';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `800 19px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`END ${Math.min(state.end, ENDS_IN_MATCH)} / ${ENDS_IN_MATCH}`, x + 18, y + 30);

  let cx = x + 170;
  ctx.font = `700 15px ${FONT}`;
  ctx.fillStyle = '#9fb6cc';
  ctx.fillText('ENDS', cx, y + 19);
  cx += 58;
  for (let e = 0; e < ENDS_IN_MATCH; e++) {
    ctx.fillStyle = e + 1 === state.end ? '#f5b921' : '#5d7892';
    ctx.fillText(String(e + 1), cx + e * 34, y + 19);
    ctx.font = `800 16px ${FONT}`;
    ctx.fillStyle = TEAMS[0].light;
    ctx.fillText(state.scores[0][e] === null ? '·' : String(state.scores[0][e]), cx + e * 34, y + 39);
    ctx.fillStyle = TEAMS[1].light;
    ctx.fillText(state.scores[1][e] === null ? '·' : String(state.scores[1][e]), cx + e * 34 + 15, y + 39);
    ctx.font = `700 15px ${FONT}`;
  }
  cx += ENDS_IN_MATCH * 34 + 26;
  ctx.font = `800 21px ${FONT}`;
  ctx.fillStyle = TEAMS[0].light;
  ctx.fillText(`${teamName(state, 0)} ${Math.round(state.rollers?.[0].value ?? state.totals[0])}`, cx, y + 31);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('—', cx + 104, y + 31);
  ctx.fillStyle = TEAMS[1].light;
  ctx.fillText(`${Math.round(state.rollers?.[1].value ?? state.totals[1])} ${teamName(state, 1)}`, cx + 130, y + 31);

  const hx = cx + 316;
  ctx.font = `700 15px ${FONT}`;
  ctx.fillStyle = '#9fb6cc';
  ctx.fillText('HAMMER', hx, y + 19);
  ctx.font = `800 18px ${FONT}`;
  ctx.fillStyle = TEAMS[state.hammer].light;
  ctx.fillText(`🔨 ${teamName(state, state.hammer)}`, hx, y + 40);

  const sx = hx + 196;
  ctx.font = `700 15px ${FONT}`;
  ctx.fillStyle = '#9fb6cc';
  ctx.fillText('STONES LEFT', sx, y + 19);
  for (let team = 0; team < 2; team++) {
    for (let i = 0; i < STONES_PER_END; i++) {
      const thrown = state.thrownCount[team] > i;
      const isNext = !thrown && state.turn === team &&
        state.thrownCount[team] === i && state.phase !== 'gameOver';
      ctx.globalAlpha = thrown ? 0.22 : 1;
      ctx.fillStyle = TEAMS[team].colour;
      ctx.beginPath();
      ctx.arc(sx + i * 21, y + 33 + (team === 0 ? -6 : 7), isNext ? 8 + Math.sin(state.time * 5) * 1.3 : 6.5, 0, Math.PI * 2);
      ctx.fill();
      if (isNext) {
        ctx.strokeStyle = '#f5b921';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;
}

function drawMessageBar(ctx, state) {
  const age = state.uiAge?.headline ?? 9;
  const slide = (1 - easeOutBack(progress(age, 0.45))) * -26;
  ctx.save();
  ctx.translate(0, slide);
  ctx.globalAlpha = easeOutCubic(progress(age, 0.3));
  ctx.fillStyle = 'rgba(10,24,40,0.85)';
  roundRect(ctx, 330, 18, 620, 72, 12);
  ctx.fill();
  ctx.strokeStyle = '#33506e';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 22px ${FONT}`;
  ctx.fillText(state.headline, VIEW.width / 2, 48);
  ctx.fillStyle = '#b9cede';
  ctx.font = `500 15.5px ${FONT}`;
  ctx.fillText(state.subline, VIEW.width / 2, 74);
  ctx.textAlign = 'left';
  ctx.restore();
}

// Clickable controls. main.js hit-tests the same rectangles.
export function getButtons(state) {
  if (state.phase === 'menu') {
    const buttons = [];
    ['rookie', 'club', 'pro'].forEach((level, i) => {
      buttons.push({
        id: `diff:${level}`,
        label: level.toUpperCase(),
        x: 430 + i * 150, y: 344, w: 132, h: 44,
        active: state.difficulty === level,
      });
    });
    buttons.push({
      id: 'mode:1p', label: 'VS RIVAL', x: 505, y: 420, w: 132, h: 44,
      active: state.mode === '1p',
    });
    buttons.push({
      id: 'mode:2p', label: '2 PLAYERS', x: 655, y: 420, w: 132, h: 44,
      active: state.mode === '2p',
    });
    buttons.push({
      id: 'start', label: '▶  START MATCH', x: 505, y: 492, w: 282, h: 56, primary: true,
    });
    return buttons;
  }
  const labels = [
    ['view', `📷 ${VIEW_NAMES[state.camera.mode]}`],
    ['mode', state.mode === '2p' ? '👥 2P' : '🤖 1P'],
    ['difficulty', `🎯 ${state.difficulty.toUpperCase()}`],
    ['pause', state.paused ? '▶ RESUME' : '⏸ PAUSE'],
    ['help', '? HELP'],
    ['mute', '🔊 SOUND'],
    ['restart', '↺ RESTART'],
  ];
  return labels.map(([id, label], i) => ({
    id, label, x: 486 + i * 104, y: 100, w: 96, h: 32,
  }));
}

function drawButtons(ctx, state) {
  if (state.phase === 'menu') return; // the menu draws its own
  for (const button of getButtons(state)) {
    const hover = state.mouse.x >= button.x && state.mouse.x <= button.x + button.w &&
      state.mouse.y >= button.y && state.mouse.y <= button.y + button.h;
    const pressed = state.buttonPress?.id === button.id
      ? Math.exp(-state.buttonPress.t * 9) : 0;
    const scale = (hover ? 1.05 : 1) - pressed * 0.09;
    ctx.save();
    ctx.translate(button.x + button.w / 2, button.y + button.h / 2);
    ctx.scale(scale, scale);
    ctx.translate(-button.w / 2, -button.h / 2);
    ctx.fillStyle = hover ? 'rgba(38,72,108,0.95)' : 'rgba(10,24,40,0.82)';
    roundRect(ctx, 0, 0, button.w, button.h, 8);
    ctx.fill();
    ctx.strokeStyle = hover ? '#f5b921' : '#33506e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 12.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(button.label, button.w / 2, 21);
    ctx.restore();
  }
  ctx.textAlign = 'left';
}

function drawPowerMeter(ctx, state) {
  const x = 120;
  const y = 540;
  const h = 78;
  ctx.fillStyle = 'rgba(10,24,40,0.88)';
  roundRect(ctx, x - 14, y - 34, 64, h + 58, 10);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('WEIGHT', x + 18, y - 14);
  ctx.fillStyle = '#27435f';
  roundRect(ctx, x, y, 36, h, 6);
  ctx.fill();
  const filled = clamp(state.chargeDisplay ?? state.charge, 0, 1) * h;
  const grad = ctx.createLinearGradient(0, y + h, 0, y);
  grad.addColorStop(0, '#3fae6a');
  grad.addColorStop(0.7, '#f5b921');
  grad.addColorStop(1, '#d63a4a');
  ctx.fillStyle = grad;
  roundRect(ctx, x, y + h - filled, 36, filled, 6);
  ctx.fill();
  // Glowing tip that swells at full weight.
  ctx.fillStyle = `rgba(255,255,255,${0.35 + clamp(state.chargeDisplay ?? 0, 0, 1) * 0.5})`;
  ctx.beginPath();
  ctx.ellipse(x + 18, y + h - filled, 17, 3.5 + Math.sin(state.time * 10) * 1.2, 0, 0, Math.PI * 2);
  ctx.fill();
  // Weight band ticks.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (const band of [0.18, 0.45, 0.75]) {
    ctx.fillRect(x - 4, y + h - band * h, 44, 1.5);
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText(weightName(state.charge), x + 18, y + h + 20);
  ctx.textAlign = 'left';
}

export function weightName(charge) {
  if (charge < 0.18) return 'GUARD';
  if (charge < 0.45) return 'DRAW';
  if (charge < 0.75) return 'HIT';
  return 'PEEL';
}

function drawSweepMeter(ctx, state) {
  const power = state.sweepDisplay ?? state.sweepPower ?? 0;
  const x = VIEW.width / 2 - 170;
  const y = 612;
  ctx.fillStyle = 'rgba(10,24,40,0.85)';
  roundRect(ctx, x, y, 340, 40, 10);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 14px ${FONT}`;
  ctx.fillText('🧹 SWEEP', x + 14, y + 26);
  ctx.fillStyle = '#27435f';
  roundRect(ctx, x + 104, y + 11, 170, 18, 6);
  ctx.fill();
  const grad = ctx.createLinearGradient(x + 104, 0, x + 274, 0);
  grad.addColorStop(0, '#3fae6a');
  grad.addColorStop(0.7, '#f5b921');
  grad.addColorStop(1, '#ff5a3c');
  ctx.fillStyle = grad;
  roundRect(ctx, x + 104, y + 11, 170 * clamp(power, 0, 1), 18, 6);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 13px ${FONT}`;
  ctx.fillText(
    power > 0.88 ? 'HARD!!' : power > 0.55 ? 'HARD!' : power > 0.15 ? 'SWEEPING' : 'WIGGLE!',
    x + 282, y + 26,
  );
}

function drawCurlDial(ctx, state) {
  const cx = 1012;
  const cy = 624;
  ctx.fillStyle = 'rgba(10,24,40,0.85)';
  roundRect(ctx, cx - 175, cy - 34, 350, 56, 10);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 14px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('◀ Q', cx - 132, cy + 5);
  ctx.fillText('E ▶', cx + 132, cy + 5);
  // Dial track with the handle position.
  ctx.strokeStyle = '#33506e';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  line(ctx, cx - 82, cy + 4, cx + 82, cy + 4);
  const hx = cx + clamp(state.spinDisplay ?? state.spin, -1, 1) * 82;
  ctx.fillStyle = TEAMS[state.turn].colour;
  ctx.beginPath();
  ctx.arc(hx, cy + 4, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 15px ${FONT}`;
  const label = state.spin === 0
    ? 'STRAIGHT'
    : `${state.spin > 0 ? 'CURL →' : '← CURL'} ${Math.abs(state.spin) >= 1 ? 'FULL' : 'HALF'}`;
  ctx.fillText(label, cx, cy - 14);
  ctx.font = `500 12px ${FONT}`;
  ctx.fillStyle = '#9fb6cc';
  ctx.fillText('Q/E or wheel', cx, cy + 18);
  ctx.textAlign = 'left';
}

// ---------------------------------------------------------------- overlays

function drawScoreBanner(ctx, state) {
  // Big animated banner as the end is scored: elastic pop in, gentle
  // float, fade as the phase timer runs out.
  const age = state.uiAge?.banner ?? 9;
  const scale = 0.55 + 0.45 * easeOutElastic(progress(age, 0.85));
  const fadeOut = clamp(state.phaseTimer / 0.7, 0, 1);
  ctx.save();
  ctx.translate(VIEW.width / 2, 300 + Math.sin(state.time * 2.1) * 4);
  ctx.scale(scale, scale);
  ctx.globalAlpha = easeOutCubic(progress(age, 0.25)) * fadeOut;
  ctx.fillStyle = 'rgba(10,24,40,0.88)';
  roundRect(ctx, -300, -64, 600, 128, 18);
  ctx.fill();
  ctx.strokeStyle = '#f5b921';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 44px ${FONT}`;
  ctx.fillText(state.bannerText || state.headline, 0, 2);
  ctx.fillStyle = '#f5b921';
  ctx.font = `800 26px ${FONT}`;
  ctx.fillText(
    `${teamName(state, 0)} ${Math.round(state.rollers?.[0].value ?? state.totals[0])} — ${Math.round(state.rollers?.[1].value ?? state.totals[1])} ${teamName(state, 1)}`,
    0, 44,
  );
  ctx.restore();
  ctx.textAlign = 'left';
}

function drawMenu(ctx, state) {
  const age = state.uiAge?.menu ?? 9;
  ctx.fillStyle = `rgba(6,16,28,${0.62 * easeOutCubic(progress(age, 0.4))})`;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.save();
  const panelIn = easeOutBack(progress(age, 0.55));
  ctx.translate(VIEW.width / 2, 363 + (1 - panelIn) * 46);
  ctx.scale(0.94 + panelIn * 0.06, 0.94 + panelIn * 0.06);
  ctx.translate(-VIEW.width / 2, -363);
  ctx.globalAlpha = easeOutCubic(progress(age, 0.35));
  ctx.fillStyle = '#10263e';
  roundRect(ctx, 380, 128, 520, 470, 18);
  ctx.fill();
  ctx.strokeStyle = '#f5b921';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 42px ${FONT}`;
  ctx.fillText('BUTTON & BROOM', VIEW.width / 2, 196);
  ctx.fillStyle = '#b9cede';
  ctx.font = `500 18px ${FONT}`;
  ctx.fillText('Four ends · six stones a side · hammer to the loser', VIEW.width / 2, 230);
  ctx.fillText('Drag back and release to throw, then sweep it home', VIEW.width / 2, 258);

  ctx.fillStyle = '#9fb6cc';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText('RIVAL DIFFICULTY', VIEW.width / 2, 332);
  ctx.fillText('MODE', VIEW.width / 2, 410);

  getButtons(state).forEach((button, index) => {
    const hover = state.mouse.x >= button.x && state.mouse.x <= button.x + button.w &&
      state.mouse.y >= button.y && state.mouse.y <= button.y + button.h;
    // Staggered entrance, then hover/press scaling like the top bar.
    const enter = easeOutBack(progress(age - 0.18 - index * 0.07, 0.45));
    const pressed = state.buttonPress?.id === button.id
      ? Math.exp(-state.buttonPress.t * 9) : 0;
    const scale = Math.max(0.01, enter) * ((hover ? 1.04 : 1) - pressed * 0.08);
    ctx.save();
    ctx.globalAlpha = easeOutCubic(progress(age - 0.18 - index * 0.07, 0.3));
    ctx.translate(button.x + button.w / 2, button.y + button.h / 2 + (1 - enter) * 18);
    ctx.scale(scale, scale);
    ctx.translate(-button.w / 2, -button.h / 2);
    ctx.fillStyle = button.primary
      ? (hover ? '#e04a5c' : '#d63a4a')
      : button.active
        ? '#2f6fd0'
        : hover
          ? '#27435f'
          : '#1b3049';
    roundRect(ctx, 0, 0, button.w, button.h, 10);
    ctx.fill();
    ctx.strokeStyle = button.active || button.primary ? '#f5b921' : '#4a6d8f';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${button.primary ? 21 : 16}px ${FONT}`;
    ctx.fillText(button.label, button.w / 2, button.h / 2 + 6);
    ctx.restore();
  });
  ctx.fillStyle = '#9fb6cc';
  ctx.font = `500 14px ${FONT}`;
  ctx.fillText('V camera · H help · P pause · M mute', VIEW.width / 2, 582);
  ctx.textAlign = 'left';
  ctx.restore();
}

function drawPaused(ctx, state) {
  const age = state?.uiAge?.pause ?? 9;
  ctx.fillStyle = `rgba(6,16,28,${0.66 * easeOutCubic(progress(age, 0.3))})`;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.save();
  const pop = easeOutBack(progress(age, 0.45));
  ctx.translate(VIEW.width / 2, 360);
  ctx.scale(0.85 + pop * 0.15, 0.85 + pop * 0.15);
  ctx.translate(-VIEW.width / 2, -360);
  ctx.globalAlpha = easeOutCubic(progress(age, 0.3));
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 52px ${FONT}`;
  ctx.fillText('⏸ PAUSED', VIEW.width / 2, 340);
  ctx.font = `500 20px ${FONT}`;
  ctx.fillStyle = '#b9cede';
  ctx.fillText('Press P or click RESUME to keep curling', VIEW.width / 2, 386);
  ctx.textAlign = 'left';
  ctx.restore();
}

function drawHelp(ctx, state) {
  const age = state.uiAge?.help ?? 9;
  ctx.fillStyle = `rgba(6,16,28,${0.8 * easeOutCubic(progress(age, 0.3))})`;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.save();
  const panelIn = easeOutCubic(progress(age, 0.45));
  ctx.translate(0, (1 - panelIn) * 34);
  ctx.globalAlpha = panelIn;
  ctx.fillStyle = '#10263e';
  roundRect(ctx, 315, 92, 650, 540, 16);
  ctx.fill();
  ctx.strokeStyle = '#4a6d8f';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 30px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('HOW TO CURL', VIEW.width / 2, 146);
  ctx.textAlign = 'left';
  ctx.font = `500 18.5px ${FONT}`;
  const lines = [
    '🎯 Aim — move the mouse; the dotted line and REST ring',
    '   show where the stone would finish',
    '🖱 Throw — drag back and release (slingshot), or hold',
    '   mouse / Space to charge the weight and release',
    '🌀 Curl — Q/E, A/D or the mouse wheel sets the handle;',
    '   the stone bends that way as it slows',
    '🧹 Sweep — while your stone slides, hold the mouse and',
    '   wiggle it fast side to side: the harder you sweep,',
    '   the farther it runs and the straighter it holds',
    '📷 V — camera: chase cam, house close-up, top down',
    '👥 Mode & difficulty — buttons up top, or the menu (R)',
    '⏸ P pause · M mute · R restart · H close help',
    '',
    'Closest stone to the button scores; only one team scores',
    'per end. A stone that never crosses the hog line (and',
    'touches nothing) comes off. Hammer throws last.',
  ];
  lines.forEach((text, i) => {
    ctx.globalAlpha = panelIn * easeOutCubic(progress(age - 0.12 - i * 0.035, 0.3));
    ctx.fillText(text, 365 + (1 - easeOutCubic(progress(age - 0.12 - i * 0.035, 0.35))) * 16, 192 + i * 30);
  });
  ctx.restore();
}

function drawGameOver(ctx, state) {
  const age = state.uiAge?.gameOver ?? 9;
  ctx.fillStyle = `rgba(6,16,28,${0.66 * easeOutCubic(progress(age, 0.5))})`;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.save();
  const pop = easeOutBack(progress(age, 0.65));
  ctx.translate(VIEW.width / 2, 356 + (1 - pop) * 40);
  ctx.scale(0.9 + pop * 0.1, 0.9 + pop * 0.1);
  ctx.translate(-VIEW.width / 2, -356);
  ctx.globalAlpha = easeOutCubic(progress(age, 0.4));
  ctx.fillStyle = '#10263e';
  roundRect(ctx, 370, 196, 540, 320, 18);
  ctx.fill();
  ctx.strokeStyle = '#f5b921';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 40px ${FONT}`;
  const [a, b] = state.totals;
  const shownA = Math.round(state.rollers?.[0].value ?? a);
  const shownB = Math.round(state.rollers?.[1].value ?? b);
  const title = state.mode === '2p'
    ? a > b ? '🔴 RED WINS!' : a < b ? '🔵 BLUE WINS!' : 'A DRAWN MATCH'
    : a > b ? '🏆 YOU WIN THE BONSPIEL!' : a < b ? 'RIVAL TAKES IT' : 'A DRAWN MATCH';
  ctx.fillText(title, VIEW.width / 2, 282);
  ctx.font = `800 32px ${FONT}`;
  ctx.fillStyle = TEAMS[0].light;
  ctx.fillText(`${teamName(state, 0)} ${shownA}`, VIEW.width / 2 - 110, 348);
  ctx.fillStyle = TEAMS[1].light;
  ctx.fillText(`${shownB} ${teamName(state, 1)}`, VIEW.width / 2 + 110, 348);
  ctx.fillStyle = '#b9cede';
  ctx.font = `500 19px ${FONT}`;
  ctx.fillText('Press R or click for the menu and another match', VIEW.width / 2, 424);
  ctx.textAlign = 'left';
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
