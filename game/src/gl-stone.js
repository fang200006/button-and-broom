// True 3D stones, rendered with raw WebGL into an off-screen canvas and
// composited into the 2D scene at exactly the layer the painted stones
// used to occupy — so sheet, trails and aim stay underneath, particles,
// broom and UI stay on top, and nothing else in the game changes.
//
// The trick that keeps the two renderers registered: the 2D camera is a
// pinhole projection (see camera.js project()), so the vertex shader
// replays that same formula per vertex, including the tilt blend toward
// the flat top-down view and the impact shake. A stone therefore sits on
// the painted ice to the pixel in all three views, while its body is a
// real lathe-turned solid: running band, bellied wall, bevelled rim,
// dished top, steel posts and a turned grip, lit by one arena light.
//
// No libraries, no network: geometry is generated, the granite texture
// is the same procedural canvas the 2D fallback stamps. If WebGL is
// unavailable the caller falls back to the painted stone.

import { SHEET, TEAMS, VIEW, clamp } from './config.js';
import { speedOf } from './physics.js';
import { textures } from './textures.js';

// Supersample factor for the off-screen GL canvas: 2x on a real GPU,
// 1x on software rasterisers, where the readback for compositing is
// the frame budget.

const VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aUv;
uniform vec4 uCam;      // camX, focal, horizon, height
uniform vec3 uBlend;    // tilt, shakeX, shakeY
uniform vec3 uStone;    // world x, y, z offset (buzz / settle)
uniform vec3 uShape;    // turn angle, radial scale, height scale
uniform float uMirror;  // 1 = ice reflection (z flipped)
varying vec3 vNormal;
varying vec2 vUv;
varying float vDepth;
varying float vZ;
void main() {
  float c = cos(uShape.x);
  float s = sin(uShape.x);
  vec2 xy = mat2(c, s, -s, c) * aPos.xy * uShape.y;
  float z = aPos.z * uShape.z;
  if (uMirror > 0.5) z = -z;
  vec3 world = vec3(uStone.x + xy.x, uStone.y + xy.y, z + uStone.z);
  vNormal = vec3(mat2(c, s, -s, c) * aNormal.xy, aNormal.z * (uMirror > 0.5 ? -1.0 : 1.0));
  vUv = aUv;
  vZ = world.z;
  float depth = max(60.0, world.x - uCam.x);
  vDepth = depth;
  float sc = uCam.y / depth;
  float px = ${VIEW.width / 2}.0 + (world.y - ${SHEET.houseY}.0) * sc;
  float py = uCam.z + (uCam.w - world.z) * sc;
  float t = uBlend.x;
  float sx = world.x + (px - world.x) * t + uBlend.y;
  float sy = world.y + (py - world.y) * t + uBlend.z;
  float ndcZ = clamp((depth - 60.0) / 1500.0, 0.0, 1.0) * 2.0 - 1.0;
  gl_Position = vec4(sx / ${VIEW.width / 2}.0 - 1.0, 1.0 - sy / ${VIEW.height / 2}.0, ndcZ, 1.0);
}`;

const FRAG = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uColour;
uniform vec3 uParams; // alpha, useTexture, specular strength
varying vec3 vNormal;
varying vec2 vUv;
varying float vDepth;
varying float vZ;
void main() {
  vec3 base = uColour;
  if (uParams.y > 0.5) base *= texture2D(uTex, vUv).rgb * 1.55;
  vec3 n = normalize(vNormal);
  // One arena light, high and to the left, matching the 2D scene:
  // toward the camera, screen-left, and up.
  vec3 lightDir = normalize(vec3(-0.38, -0.52, 0.76));
  vec3 viewDir = normalize(vec3(-0.92, 0.0, 0.39));
  float diffuse = max(dot(n, lightDir), 0.0);
  vec3 halfDir = normalize(lightDir + viewDir);
  float spec = pow(max(dot(n, halfDir), 0.0), 64.0) * uParams.z;
  float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0) * 0.16;
  vec3 colour = base * (0.42 + 0.72 * diffuse) + spec + rim * vec3(0.75, 0.85, 0.95);
  // Gentle aerial haze so far stones settle into the arena light.
  float haze = clamp((vDepth - 700.0) / 1400.0, 0.0, 0.22);
  colour = mix(colour, vec3(0.62, 0.70, 0.79), haze);
  float alpha = uParams.x;
  if (vZ < 0.0) alpha *= clamp(1.0 + vZ / 30.0, 0.0, 1.0);
  gl_FragColor = vec4(colour, alpha);
}`;

// ------------------------------------------------------------ geometry

function lathe(profile, segments = 64) {
  // Profile points are [radius, z] ordered from the underside centre,
  // out along the running band, up the wall and in across the top, so
  // the outward normal is the profile tangent rotated a quarter turn.
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  let vAcc = 0;
  const vs = profile.map((p, i) => {
    if (i > 0) {
      const q = profile[i - 1];
      vAcc += Math.hypot(p[0] - q[0], p[1] - q[1]) / 30;
    }
    return vAcc;
  });
  for (let i = 0; i < profile.length; i++) {
    const [r, z] = profile[i];
    const prev = profile[Math.max(0, i - 1)];
    const next = profile[Math.min(profile.length - 1, i + 1)];
    let nr = next[1] - prev[1];
    let nz = -(next[0] - prev[0]);
    const len = Math.hypot(nr, nz) || 1;
    nr /= len; nz /= len;
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      pos.push(r * ca, r * sa, z);
      norm.push(nr * ca, nr * sa, nz);
      uv.push((j / segments) * 3, vs[i]);
    }
  }
  for (let i = 0; i < profile.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j;
      const b = a + segments + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { pos, norm, uv, idx };
}

function cylinder(from, to, radius, segments = 24) {
  const axis = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const len = Math.hypot(...axis) || 1;
  const dir = axis.map((v) => v / len);
  const helper = Math.abs(dir[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  let u = [
    dir[1] * helper[2] - dir[2] * helper[1],
    dir[2] * helper[0] - dir[0] * helper[2],
    dir[0] * helper[1] - dir[1] * helper[0],
  ];
  const ul = Math.hypot(...u) || 1;
  u = u.map((v) => v / ul);
  const w = [
    dir[1] * u[2] - dir[2] * u[1],
    dir[2] * u[0] - dir[0] * u[2],
    dir[0] * u[1] - dir[1] * u[0],
  ];
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  for (const end of [from, to]) {
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const n = [0, 1, 2].map((k) => u[k] * Math.cos(a) + w[k] * Math.sin(a));
      pos.push(end[0] + n[0] * radius, end[1] + n[1] * radius, end[2] + n[2] * radius);
      norm.push(...n);
      uv.push(j / segments, end === from ? 0 : len / 12);
    }
  }
  for (let j = 0; j < segments; j++) {
    const a = j;
    const b = j + segments + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  return { pos, norm, uv, idx };
}

function sphere(centre, radius, segments = 20, rings = 12) {
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= rings; i++) {
    const phi = (i / rings) * Math.PI;
    for (let j = 0; j <= segments; j++) {
      const theta = (j / segments) * Math.PI * 2;
      const n = [
        Math.sin(phi) * Math.cos(theta),
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi),
      ];
      pos.push(centre[0] + n[0] * radius, centre[1] + n[1] * radius, centre[2] + n[2] * radius);
      norm.push(...n);
      uv.push(j / segments, i / rings);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j;
      const b = a + segments + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { pos, norm, uv, idx };
}

function merge(parts) {
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  for (const part of parts) {
    const base = pos.length / 3;
    pos.push(...part.pos);
    norm.push(...part.norm);
    uv.push(...part.uv);
    for (const i of part.idx) idx.push(i + base);
  }
  return { pos, norm, uv, idx };
}

// Stone dimensions in world units (radius 17 = the physics radius):
// a real stone is about 0.39 as tall as it is wide, handle included
// roughly 0.65. Slightly chunkier here so it reads at game distance.
const BODY_PROFILE = [
  [0, 0.9], [9.5, 0.9], [12.8, 0.25], [15.6, 0], [16.7, 0.7],
  [17, 2.2], [17, 4.6], [16.55, 6.4], [16.9, 9.2], [16.5, 11.8],
  [15.2, 13.9], [13.1, 15.1], [11.4, 15.3], [10.6, 14.7], [0, 14.35],
];
const DISC_PROFILE = [
  [0, 14.2], [10.4, 14.2], [11, 14.75], [10.7, 15.35], [9.6, 15.6], [0, 15.6],
];
const GRIP_HALF = 8;
const GRIP_Z = 21.4;

function buildMeshes() {
  return {
    body: lathe(BODY_PROFILE, 72),
    disc: lathe(DISC_PROFILE, 56),
    posts: merge([
      cylinder([-GRIP_HALF, 0, 14.9], [-GRIP_HALF + 0.5, 0, GRIP_Z - 0.6], 1.65),
      cylinder([GRIP_HALF, 0, 14.9], [GRIP_HALF - 0.5, 0, GRIP_Z - 0.6], 1.65),
      sphere([-GRIP_HALF, 0, 15.1], 2.3),
      sphere([GRIP_HALF, 0, 15.1], 2.3),
    ]),
    grip: merge([
      cylinder([-GRIP_HALF, 0, GRIP_Z], [GRIP_HALF, 0, GRIP_Z], 2.55, 28),
      sphere([-GRIP_HALF, 0, GRIP_Z], 2.55),
      sphere([GRIP_HALF, 0, GRIP_Z], 2.55),
    ]),
  };
}

// ------------------------------------------------------------ GL setup

let glState = null; // null = untried, false = unavailable

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function initGL() {
  if (typeof document === 'undefined') return false;
  try {
    // Prefer the stacked DOM layer (browser composites, no readback);
    // fall back to an off-screen canvas composited by hand.
    const domCanvas = document.getElementById('gl-stones');
    const canvas = domCanvas || document.createElement('canvas');
    canvas.width = VIEW.width;
    canvas.height = VIEW.height;
    const gl = canvas.getContext('webgl', {
      alpha: true, antialias: true, depth: true, premultipliedAlpha: true,
    }) || canvas.getContext('experimental-webgl');
    if (!gl) return false;
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : '';
    if (!/swiftshader|software|llvmpipe/i.test(renderer)) {
      canvas.width = VIEW.width * 2;
      canvas.height = VIEW.height * 2;
    }
    const vert = compile(gl, gl.VERTEX_SHADER, VERT);
    const frag = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vert || !frag) return false;
    const program = gl.createProgram();
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;

    const buffers = {};
    for (const [name, mesh] of Object.entries(buildMeshes())) {
      const make = (data, target, type) => {
        const buf = gl.createBuffer();
        gl.bindBuffer(target, buf);
        gl.bufferData(target, new type(data), gl.STATIC_DRAW);
        return buf;
      };
      buffers[name] = {
        pos: make(mesh.pos, gl.ARRAY_BUFFER, Float32Array),
        norm: make(mesh.norm, gl.ARRAY_BUFFER, Float32Array),
        uv: make(mesh.uv, gl.ARRAY_BUFFER, Float32Array),
        idx: make(mesh.idx, gl.ELEMENT_ARRAY_BUFFER, Uint16Array),
        count: mesh.idx.length,
      };
    }

    // Granite from the same procedural canvas as the 2D fallback.
    const texCanvas = textures().graniteWall;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (texCanvas) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texCanvas);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA,
        gl.UNSIGNED_BYTE, new Uint8Array([128, 138, 148, 255]));
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);

    const loc = (name) => gl.getUniformLocation(program, name);
    return {
      canvas, gl, program, buffers, texture, domLayer: Boolean(domCanvas),
      attrib: {
        pos: gl.getAttribLocation(program, 'aPos'),
        norm: gl.getAttribLocation(program, 'aNormal'),
        uv: gl.getAttribLocation(program, 'aUv'),
      },
      uniform: {
        cam: loc('uCam'), blend: loc('uBlend'), stone: loc('uStone'),
        shape: loc('uShape'), mirror: loc('uMirror'), colour: loc('uColour'),
        params: loc('uParams'), tex: loc('uTex'),
      },
    };
  } catch {
    return false;
  }
}

function hexColour(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const STEEL = [0.62, 0.68, 0.74];
const GRANITE_TINT = [1.02, 1.04, 1.08];

// Draw every stone (plus reflections and motion-blur ghosts) into the
// GL canvas and composite it onto ctx. Returns false when WebGL is not
// available so the caller can paint the 2D stones instead.
export function drawStonesGL(ctx, state, stones) {
  if (glState === null) glState = initGL();
  if (!glState) return false;
  const { canvas, gl, program, buffers, texture, attrib, uniform } = glState;
  const cam = state.camera;

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(uniform.tex, 0);
  gl.uniform4f(uniform.cam, cam.camX, cam.focal, cam.horizon, cam.height);
  gl.uniform3f(uniform.blend, cam.tilt, cam.shakeX, cam.shakeY);
  for (const key of ['pos', 'norm', 'uv']) gl.enableVertexAttribArray(attrib[key]);

  const drawMesh = (name, colour, alpha, useTex, spec) => {
    const buf = buffers[name];
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.pos);
    gl.vertexAttribPointer(attrib.pos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.norm);
    gl.vertexAttribPointer(attrib.norm, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.uv);
    gl.vertexAttribPointer(attrib.uv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.idx);
    gl.uniform3f(uniform.colour, colour[0], colour[1], colour[2]);
    gl.uniform3f(uniform.params, alpha, useTex ? 1 : 0, spec);
    gl.drawElements(gl.TRIANGLES, buf.count, gl.UNSIGNED_SHORT, 0);
  };

  const drawStone = (stone, x, y, alpha, mirror, ghost) => {
    const team = TEAMS[stone.team];
    const teamColour = hexColour(team.colour);
    const speed = speedOf(stone);
    const buzz = ghost ? 0 : Math.sin((state.time ?? 0) * 57 + stone.id * 2.7) *
      clamp(speed / 300, 0, 1) * 0.5;
    const isDelivery = (state.phase === 'aim' || state.phase === 'charging') &&
      !state.stones.includes(stone);
    let squashAmt = stone.squash ?? 0;
    if (isDelivery && state.phase === 'charging') {
      squashAmt = Math.max(squashAmt, (state.chargeDisplay ?? 0) * 0.55);
    }
    const settleAmt = Math.sin(clamp(stone.settle ?? 0, 0, 1) * Math.PI);
    const turn = stone.id * 0.7 + (stone.rotation ?? 0);
    gl.uniform3f(uniform.stone, x, y, buzz - settleAmt * 0.7);
    gl.uniform3f(uniform.shape, turn, 1 + squashAmt * 0.16,
      1 - squashAmt * 0.13 - settleAmt * 0.05);
    gl.uniform1f(uniform.mirror, mirror ? 1 : 0);
    drawMesh('body', GRANITE_TINT, alpha, true, 0.42);
    drawMesh('disc', teamColour, alpha, false, 0.55);
    if (!ghost) {
      drawMesh('posts', STEEL, alpha, false, 0.8);
      drawMesh('grip', teamColour, alpha, false, 0.6);
    }
  };

  // Reflections first, depth-write off: the mirrored stone under the
  // ice, fading with depth in the fragment shader.
  if (cam.tilt > 0.08) {
    gl.depthMask(false);
    for (const stone of stones) drawStone(stone, stone.x, stone.y, 0.20, true, false);
    gl.depthMask(true);
  }
  // Motion-blur ghosts along the recent path of a fast stone.
  gl.depthMask(false);
  for (const stone of stones) {
    const speed = speedOf(stone);
    if (speed > 170 && stone.trail.length > 4) {
      const ghosts = Math.min(4, Math.floor(speed / 90));
      for (let g = ghosts; g >= 1; g--) {
        const point = stone.trail[stone.trail.length - 1 - g * 2];
        if (!point) continue;
        const alpha = 0.10 * (1 - g / (ghosts + 1)) * clamp(speed / 340, 0, 1);
        drawStone(stone, point.x, point.y, alpha, false, true);
      }
    }
  }
  gl.depthMask(true);
  // The stones themselves; the depth buffer sorts overlaps for real.
  for (const stone of stones) drawStone(stone, stone.x, stone.y, 1, false, false);

  if (!glState.domLayer && ctx) ctx.drawImage(canvas, 0, 0, VIEW.width, VIEW.height);
  return true;
}
