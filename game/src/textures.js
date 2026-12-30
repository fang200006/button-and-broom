// Pre-rendered procedural textures: granite for the stones and pebbled
// ice grain. Painted once into off-screen canvases at startup, then
// stamped with drawImage every frame — real material detail with no
// image files, no network, and no per-frame noise cost. In a headless
// logic test (no document) every texture is null and the renderer
// falls back to flat gradients.

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Curling granite: blue-grey stone shot through with dark mica flecks,
// pale quartz grains and the odd rusty mineral spot. `tone` shifts the
// base so the top face can read lighter than the side wall.
function graniteTexture(seed, base, flecks) {
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const g = c.getContext('2d');
  const rand = seededRand(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  // Broad mineral clouding so the surface is never one flat tone.
  for (let i = 0; i < 46; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 18 + rand() * 58;
    const cloud = g.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() > 0.5;
    cloud.addColorStop(0, dark ? 'rgba(38,46,56,0.09)' : 'rgba(214,224,233,0.08)');
    cloud.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = cloud;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // Dense crystal grain: thousands of tiny angular flecks.
  for (let i = 0; i < flecks; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 0.4 + Math.pow(rand(), 2.6) * 1.7;
    const pick = rand();
    g.fillStyle =
      pick < 0.42 ? 'rgba(24,30,38,0.38)' // black mica
        : pick < 0.72 ? 'rgba(226,234,242,0.42)' // quartz
          : pick < 0.88 ? 'rgba(96,116,138,0.36)' // blue-grey feldspar
            : pick < 0.96 ? 'rgba(150,164,178,0.5)'
              : 'rgba(146,104,72,0.5)'; // rare rusty spot
    g.save();
    g.translate(x, y);
    g.rotate(rand() * Math.PI);
    g.fillRect(-r, -r * 0.55, r * 2, r * 1.1);
    g.restore();
  }
  // A few larger polished crystals that catch the light.
  for (let i = 0; i < 90; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1 + rand() * 2.2;
    g.fillStyle = 'rgba(240,247,252,0.75)';
    g.beginPath();
    g.arc(x, y, r * 0.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(20,28,36,0.35)';
    g.beginPath();
    g.arc(x + r * 0.7, y + r * 0.7, r * 0.45, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

// Pebbled ice: the frozen droplet bumps a real sheet is sprayed with.
// Each pebble is a lit dome — bright top-left, shaded bottom-right —
// on a transparent tile the renderer stretches in perspective bands.
function pebbleTexture() {
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const g = c.getContext('2d');
  const rand = seededRand(20261230);
  for (let i = 0; i < 1500; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 0.9 + Math.pow(rand(), 1.8) * 2.4;
    // Shade crescent first, then the lit dome offset toward the light.
    g.fillStyle = 'rgba(96,132,168,0.13)';
    g.beginPath();
    g.ellipse(x + r * 0.35, y + r * 0.5, r, r * 0.72, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.34)';
    g.beginPath();
    g.ellipse(x - r * 0.18, y - r * 0.28, r * 0.82, r * 0.58, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(x - r * 0.34, y - r * 0.42, Math.max(0.4, r * 0.3), 0, Math.PI * 2);
    g.fill();
  }
  // Faint skate-like scuffs baked into the sheet.
  g.lineCap = 'round';
  for (let i = 0; i < 60; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const len = 8 + rand() * 42;
    const a = rand() * Math.PI * 2;
    g.strokeStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(110,148,184,0.14)';
    g.lineWidth = 0.7 + rand();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len * 0.4);
    g.stroke();
  }
  return c;
}

// Soft radial sprite for ice mist: denser core, feathered edge, a hint
// of blue in the shadow side so puffs read as volume, not white discs.
function mistTexture() {
  const c = makeCanvas(128, 128);
  if (!c) return null;
  const g = c.getContext('2d');
  const rand = seededRand(777001);
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.pow(rand(), 1.6) * 30;
    const x = 64 + Math.cos(a) * d;
    const y = 64 + Math.sin(a) * d * 0.8;
    const r = 14 + rand() * 26;
    const puff = g.createRadialGradient(x, y, 0, x, y, r);
    puff.addColorStop(0, 'rgba(252,254,255,0.07)');
    puff.addColorStop(0.65, 'rgba(226,240,250,0.03)');
    puff.addColorStop(1, 'rgba(210,232,248,0)');
    g.fillStyle = puff;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

let cache = null;

export function textures() {
  if (!cache) {
    cache = {
      graniteTop: graniteTexture(112233, '#9aa5b0', 4200),
      graniteWall: graniteTexture(445566, '#79848f', 3800),
      pebble: pebbleTexture(),
      mist: mistTexture(),
    };
  }
  return cache;
}
