// FROSTLINE — Aurora Glider Post
// A complete flight game in one module: a hand-written software 3D renderer on a
// 2D canvas (no library, no WebGL, no network request) draws a moonlit alpine
// valley — snow peaks, pine slopes, a cabin village with lit windows, and a
// frozen lake with a marked ice runway — under moving aurora ribbons. You fly a
// red-and-white sailplane with no engine: trade height for speed, ride thermals,
// thread the ten aurora rings, then put her down on the ice strip.
//
// Controls: W/S or ↑/↓ pitch · A/D or ←/→ bank · mouse steers too ·
// Space airbrake · C camera (chase/cockpit) · P pause · R restart · M mute.

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = cv.width, H = cv.height;
const statusEl = document.getElementById('status');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angNorm(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
function hash(x, z) { let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return n - Math.floor(n); }

// ---------------------------------------------------------------- world shape
const LAKE = { x: 140, z: 980, rx: 430, rz: 540 };
const STRIP = { x0: 104, x1: 176, z0: 600, z1: 1360 }; // ice runway on the lake
const PEAKS = [
  [-950, -500, 520, 620], [900, -650, 560, 700], [-1150, 350, 640, 760],
  [1180, 250, 600, 720], [-900, 1250, 700, 820], [1050, 1400, 660, 780],
  [-350, 2050, 760, 900], [650, 2150, 720, 860], [0, -1350, 480, 700],
  [-1500, 900, 780, 900], [1550, 950, 760, 880],
];
function rawHeight(x, z) {
  let h = 26 + 18 * Math.sin(x * 0.0016 + 1.7) * Math.cos(z * 0.0013)
        + 12 * Math.sin(x * 0.004 + z * 0.0027);
  for (const [px, pz, ph, pr] of PEAKS) {
    const dx = x - px, dz = z - pz;
    h += ph * 0.74 * Math.exp(-(dx * dx + dz * dz) / (pr * pr * 0.42));
  }
  // Carve the valley the course runs up.
  const valley = Math.exp(-Math.pow((x - 40 * Math.sin(z * 0.0009)) / 520, 2));
  h = lerp(h, 34 + 20 * Math.sin(z * 0.0011), valley * 0.72);
  return h;
}
function lakeFactor(x, z) {
  const d = Math.pow((x - LAKE.x) / LAKE.rx, 2) + Math.pow((z - LAKE.z) / LAKE.rz, 2);
  return clamp((1.18 - d) / 0.36, 0, 1); // 1 = fully on the frozen lake
}
function heightAt(x, z) {
  const lf = lakeFactor(x, z);
  return lerp(rawHeight(x, z), 2, Math.pow(lf, 1.4));
}
const onStrip = (x, z) => x > STRIP.x0 && x < STRIP.x1 && z > STRIP.z0 && z < STRIP.z1;

const RINGS = [
  [0, 288, -520], [-190, 290, -180], [150, 315, 150], [-260, 340, 470],
  [60, 300, 760], [330, 275, 1010], [-60, 250, 1240], [-330, 300, 1520],
  [120, 340, 1800], [140, 210, 1080], // last ring lines you up over the strip
].map(([x, y, z]) => ({ x, y, z, r: 34, got: false }));
const THERMALS = [[-240, -40], [210, 330], [-180, 880], [300, 1420], [-40, 1680]]
  .map(([x, z]) => ({ x, z, r: 105 }));
const CABINS = [];
for (let i = 0; i < 26; i++) {
  const x = -330 + hash(i, 7) * 190, z = 620 + hash(i, 13) * 620;
  CABINS.push({ x, z, y: heightAt(x, z), rot: hash(i, 3) * TAU, warm: 0.6 + hash(i, 5) * 0.4 });
}

// --------------------------------------------------------------------- state
const S = {
  mode: 'title', // title | flying | paused | landed | crashed
  x: 0, y: 300, z: -900, heading: 0, pitch: -0.04, roll: 0, speed: 34, vy: 0,
  throttle: 0, score: 0, rings: 0, time: 0, camera: 'chase', msg: '', msgT: 0,
  shake: 0, vario: 0, inThermal: false, grade: '', muted: false, t: 0,
};
function reset() {
  Object.assign(S, {
    mode: 'flying', x: 0, y: 300, z: -900, heading: 0, pitch: -0.04, roll: 0,
    speed: 34, vy: 0, score: 0, rings: 0, time: 0, msg: 'Thread the aurora rings — then land on the ice strip',
    msgT: 5, shake: 0, grade: '',
  });
  for (const r of RINGS) r.got = false;
  statusEl.textContent = 'FROSTLINE — flying. A/D bank · W/S pitch · Space airbrake · C camera';
}

// --------------------------------------------------------------------- audio
let AC = null, windGain = null, varioOsc = null, varioGain = null;
function ensureAudio() {
  if (AC || S.muted) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const len = AC.sampleRate * 2, buf = AC.createBuffer(1, len, AC.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const filt = AC.createBiquadFilter(); filt.type = 'bandpass'; filt.frequency.value = 620; filt.Q.value = 0.6;
    windGain = AC.createGain(); windGain.gain.value = 0.0;
    src.connect(filt).connect(windGain).connect(AC.destination); src.start();
    varioOsc = AC.createOscillator(); varioOsc.type = 'sine'; varioOsc.frequency.value = 760;
    varioGain = AC.createGain(); varioGain.gain.value = 0;
    varioOsc.connect(varioGain).connect(AC.destination); varioOsc.start();
  } catch { AC = null; }
}
function chime(freq = 1180, dur = 0.35, gain = 0.12) {
  if (!AC || S.muted) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
  o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}

// --------------------------------------------------------------------- input
const keys = {};
let mouse = null;
addEventListener('keydown', (e) => {
  keys[e.key.toLowerCase()] = true;
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) e.preventDefault();
  ensureAudio();
  if (e.key === 'Enter' && S.mode !== 'flying') reset();
  if (e.key.toLowerCase() === 'r') reset();
  if (e.key.toLowerCase() === 'c') S.camera = S.camera === 'chase' ? 'cockpit' : 'chase';
  if (e.key.toLowerCase() === 'p' && (S.mode === 'flying' || S.mode === 'paused'))
    S.mode = S.mode === 'flying' ? 'paused' : 'flying';
  if (e.key.toLowerCase() === 'm') { S.muted = !S.muted; if (windGain) windGain.gain.value = 0; if (varioGain) varioGain.gain.value = 0; }
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
cv.addEventListener('mousemove', (e) => {
  const r = cv.getBoundingClientRect();
  mouse = { x: (e.clientX - r.left) / r.width * 2 - 1, y: (e.clientY - r.top) / r.height * 2 - 1 };
});
cv.addEventListener('click', () => { ensureAudio(); if (S.mode !== 'flying') reset(); });

// ------------------------------------------------------------------- physics
function step(dt) {
  if (S.mode !== 'flying') return;
  S.time += dt;
  const pitchIn = (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0)
    + (mouse ? -mouse.y * 0.55 : 0);
  const rollIn = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0)
    + (mouse ? mouse.x * 0.8 : 0);
  S.pitch = clamp(S.pitch + clamp(pitchIn, -1.2, 1.2) * 0.85 * dt, -0.52, 0.42);
  if (!pitchIn) S.pitch = lerp(S.pitch, -0.045, dt * 0.55); // sailplane trims nose-down a touch
  S.roll = clamp(S.roll + clamp(rollIn, -1.2, 1.2) * 2.1 * dt, -1.05, 1.05);
  if (!rollIn) S.roll = lerp(S.roll, 0, dt * 1.5);
  S.heading = angNorm(S.heading + Math.sin(S.roll) * (22 / Math.max(S.speed, 16)) * dt * 1.55);

  const brake = keys[' '] ? 1 : 0;
  const accel = -Math.sin(S.pitch) * 9.8 - 0.011 * S.speed * S.speed * 0.16 - brake * 7.5
    - Math.abs(Math.sin(S.roll)) * 1.1;
  S.speed = clamp(S.speed + accel * dt, 9, 68);
  const stalled = S.speed < 16.5;
  if (stalled) S.pitch = lerp(S.pitch, -0.38, dt * 1.8); // nose drops, as it should

  S.inThermal = false;
  let lift = 0;
  for (const th of THERMALS) {
    const dx = S.x - th.x, dz = S.z - th.z;
    if (dx * dx + dz * dz < th.r * th.r) { lift = 4.6; S.inThermal = true; }
  }
  const sink = 1.05 + Math.pow(Math.max(0, 24 - S.speed), 2) * 0.045 + brake * 1.6 + Math.abs(S.roll) * 0.9;
  S.vy = Math.sin(S.pitch) * S.speed - sink + lift + (stalled ? -4.5 : 0);
  S.vario = lerp(S.vario, S.vy, dt * 2.2);
  S.x += Math.sin(S.heading) * Math.cos(S.pitch) * S.speed * dt;
  S.z += Math.cos(S.heading) * Math.cos(S.pitch) * S.speed * dt;
  S.y += S.vy * dt;
  S.y = Math.min(S.y, 950);
  if (S.msgT > 0) S.msgT -= dt;

  for (const r of RINGS) {
    if (r.got) continue;
    const dx = S.x - r.x, dy = S.y - r.y, dz = S.z - r.z;
    if (dx * dx + dy * dy + dz * dz < r.r * r.r) {
      r.got = true; S.rings++;
      const centre = 1 - Math.sqrt(dx * dx + dy * dy) / r.r;
      const pts = Math.round(400 + centre * 600);
      S.score += pts;
      S.msg = `Ring ${S.rings}/10 · +${pts}`; S.msgT = 2.6;
      chime(1040 + S.rings * 60, 0.4, 0.14);
      if (S.rings === RINGS.length) { S.msg = 'All ten rings — bring her home to the ice strip'; S.msgT = 4; }
    }
  }

  const ground = heightAt(S.x, S.z);
  if (S.y <= ground + 1.6) {
    const gentle = S.vy > -4.2 && Math.abs(S.roll) < 0.28 && S.speed < 38;
    if (onStrip(S.x, S.z) && gentle) {
      const bonus = Math.round(1500 + S.rings * 120 - S.time * 2 + (38 - S.speed) * 18);
      S.score += Math.max(400, bonus);
      S.mode = 'landed';
      S.grade = S.rings >= 9 ? 'S — Aurora Postmaster' : S.rings >= 7 ? 'A — Frostline Ace'
        : S.rings >= 5 ? 'B — Valley Regular' : S.rings >= 3 ? 'C — Still Warm' : 'D — The lake thanks you';
      S.msg = `Touchdown on the ice · ${S.grade}`;
      chime(880, 0.6, 0.14); setTimeout(() => chime(1320, 0.7, 0.12), 180);
      statusEl.textContent = `FROSTLINE — landed. Score ${S.score}. Press R to fly again`;
    } else if (lakeFactor(S.x, S.z) > 0.85 && gentle) {
      S.mode = 'landed'; S.grade = 'C — Walked in from the lake';
      S.msg = 'Down safe on the frozen lake, off the strip';
      statusEl.textContent = `FROSTLINE — lake landing. Score ${S.score}. Press R to fly again`;
    } else {
      S.mode = 'crashed'; S.shake = 1;
      S.msg = S.speed >= 38 ? 'Too fast — the snowbank wins' : 'Into the pines. The aurora looks away.';
      chime(140, 0.8, 0.16);
      statusEl.textContent = `FROSTLINE — crashed. Score ${S.score}. Press R to fly again`;
    }
    S.y = ground + 1.6;
  }
  if (AC && !S.muted) {
    windGain.gain.value = clamp(0.015 + S.speed * 0.0016, 0, 0.11);
    const climbing = S.vario > 0.4;
    varioGain.gain.value = climbing ? 0.028 : 0;
    varioOsc.frequency.value = 680 + S.vario * 90 + (Math.sin(S.t * 9) > 0 ? 60 : 0);
  }
}

// ------------------------------------------------------------------ renderer
function camera() {
  const back = S.camera === 'chase' ? 26 : 0, up = S.camera === 'chase' ? 8.5 : 1.7;
  return {
    x: S.x - Math.sin(S.heading) * back, y: S.y + up, z: S.z - Math.cos(S.heading) * back,
    heading: S.heading, pitch: S.pitch * 0.72 - 0.055, roll: S.roll * 0.62,
  };
}
function projector(cam) {
  const sh = Math.sin(cam.heading), ch = Math.cos(cam.heading);
  const sp = Math.sin(cam.pitch), cp = Math.cos(cam.pitch);
  const sr = Math.sin(cam.roll), cr = Math.cos(cam.roll);
  const f = H * 1.02;
  return (x, y, z) => {
    let dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    let fwd = dx * sh + dz * ch, right = dx * ch - dz * sh, up = dy;
    let f2 = fwd * cp - up * sp, u2 = fwd * sp + up * cp;
    let r2 = right * cr - u2 * sr, u3 = right * sr + u2 * cr;
    if (f2 < 4) return null;
    return { x: W / 2 + f * r2 / f2, y: H / 2 - f * u3 / f2, d: f2, s: f / f2 };
  };
}
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#050d24'); g.addColorStop(0.42, '#0b2440');
  g.addColorStop(0.68, '#17506b'); g.addColorStop(1, '#2b7d8c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 170; i++) {
    const x = hash(i, 21) * W, y = hash(i, 22) * H * 0.55;
    ctx.fillStyle = `rgba(255,255,255,${0.25 + hash(i, 23) * 0.7})`;
    ctx.fillRect(x, y, hash(i, 24) > 0.9 ? 2.4 : 1.3, 1.3);
  }
  // Aurora ribbons: three translucent sine curtains drifting with time.
  const bands = [['rgba(64,255,170,', 0.20, 84, 0.9], ['rgba(64,220,255,', 0.13, 132, 0.6], ['rgba(190,120,255,', 0.09, 182, 0.4]];
  for (const [col, alpha, baseY, sp] of bands) {
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      for (let x = -40; x <= W + 40; x += 26) {
        const y = baseY + layer * 17 + Math.sin(x * 0.0042 + S.t * sp + layer) * 34
          + Math.sin(x * 0.011 - S.t * sp * 0.7) * 13;
        x === -40 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      for (let x = W + 40; x >= -40; x -= 26) {
        const y = baseY + 88 + layer * 17 + Math.sin(x * 0.0042 + S.t * sp + layer) * 34;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = `${col}${alpha * (1 - layer * 0.28)})`;
      ctx.fill();
    }
  }
  // Moon with halo, upper right.
  const mx = W * 0.83, my = H * 0.14;
  const halo = ctx.createRadialGradient(mx, my, 8, mx, my, 95);
  halo.addColorStop(0, 'rgba(235,245,255,0.55)'); halo.addColorStop(1, 'rgba(235,245,255,0)');
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(mx, my, 95, 0, TAU); ctx.fill();
  ctx.fillStyle = '#eef5ff'; ctx.beginPath(); ctx.arc(mx, my, 27, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(170,190,215,0.5)';
  for (const [ox, oy, r] of [[-8, -4, 6], [9, 7, 4.5], [3, -12, 3.5]]) {
    ctx.beginPath(); ctx.arc(mx + ox, my + oy, r, 0, TAU); ctx.fill();
  }
}
function terrainColour(x, z, h, slope) {
  if (onStrip(x, z)) return '#cfe8f2';
  const lf = lakeFactor(x, z);
  if (lf > 0.82) return hash(Math.floor(x / 50), Math.floor(z / 50)) > 0.5 ? '#b9dcea' : '#a9d2e6';
  const n = hash(Math.floor(x / 50), Math.floor(z / 50)) * 14 - 7;
  if (h > 330) return `rgb(${226 + n},${238 + n},${248 + n})`;          // snowfields
  if (h > 190) return `rgb(${168 + n},${196 + n},${218 + n})`;          // high snow
  if (slope > 0.85) return `rgb(${96 + n},${116 + n},${138 + n})`;      // rock faces
  if (h > 95) return `rgb(${74 + n},${112 + n},${118 + n})`;            // pine slopes
  return `rgb(${196 + n},${222 + n},${232 + n})`;                        // valley snow
}
function drawWorld(P) {
  const step = 50, ext = 1650;
  const cx = Math.round(S.x / step) * step, cz = Math.round(S.z / step) * step;
  const quads = [];
  for (let gx = cx - ext; gx < cx + ext; gx += step) {
    for (let gz = cz - ext; gz < cz + ext; gz += step) {
      const mx = gx + step / 2, mz = gz + step / 2;
      const dx = mx - S.x, dz = mz - S.z;
      if (dx * dx + dz * dz > ext * ext) continue;
      const corners = [[gx, gz], [gx + step, gz], [gx + step, gz + step], [gx, gz + step]]
        .map(([x, z]) => ({ x, z, h: heightAt(x, z) }));
      const pts = corners.map((c) => P(c.x, c.h, c.z));
      if (pts.some((p) => !p)) continue;
      const hAvg = corners.reduce((a, c) => a + c.h, 0) / 4;
      const slope = Math.max(...corners.map((c) => c.h)) - Math.min(...corners.map((c) => c.h));
      quads.push({ pts, d: Math.hypot(dx, dz), col: terrainColour(mx, mz, hAvg, slope / step), mx, mz });
    }
  }
  const gg = ctx.createLinearGradient(0, H * 0.40, 0, H);
  gg.addColorStop(0, '#33566e'); gg.addColorStop(0.45, '#7fa6ba'); gg.addColorStop(1, '#c4dde9');
  ctx.fillStyle = gg; ctx.fillRect(0, H * 0.40, W, H * 0.60);
  // Distant ridge silhouette so the valley never ends in a flat band.
  for (const [base, amp, col] of [[0.47, 0.10, 'rgba(38,74,102,0.85)'], [0.52, 0.07, 'rgba(62,102,128,0.9)']]) {
    ctx.beginPath(); ctx.moveTo(-20, H * 0.62);
    for (let x = -20; x <= W + 20; x += 54) {
      const peak = hash(Math.floor(x / 54), base * 100) * amp + Math.sin(x * 0.004 + base * 40) * 0.025;
      ctx.lineTo(x, H * (base - peak));
      ctx.lineTo(x + 27, H * (base - peak * 0.35));
    }
    ctx.lineTo(W + 20, H * 0.62); ctx.closePath();
    ctx.fillStyle = col; ctx.fill();
  }
  quads.sort((a, b) => b.d - a.d);
  for (const q of quads) {
    ctx.beginPath();
    q.pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
    ctx.fillStyle = q.col; ctx.fill();
    ctx.strokeStyle = 'rgba(20,50,80,0.055)'; ctx.lineWidth = 1; ctx.stroke();
  }
  drawStripMarkings(P);
  drawTrees(P);
  drawCabins(P);
  drawThermals(P);
  drawRings(P);
}
function poly(P, pts, fill) {
  const ps = pts.map(([x, y, z]) => P(x, y, z));
  if (ps.some((p) => !p)) return;
  ctx.beginPath();
  ps.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function drawStripMarkings(P) {
  // Threshold bars, centreline dashes and edge lights on the ice runway.
  for (let z = STRIP.z0 + 26; z < STRIP.z1 - 20; z += 64)
    poly(P, [[136, 2.6, z], [144, 2.6, z], [144, 2.6, z + 34], [136, 2.6, z + 34]], 'rgba(255,255,255,0.92)');
  for (const x of [STRIP.x0 + 5, STRIP.x1 - 5])
    poly(P, [[x - 2.4, 2.6, STRIP.z0], [x + 2.4, 2.6, STRIP.z0], [x + 2.4, 2.6, STRIP.z1], [x - 2.4, 2.6, STRIP.z1]], 'rgba(224,49,49,0.85)');
  for (let z = STRIP.z0; z <= STRIP.z1; z += 76) {
    for (const x of [STRIP.x0 - 4, STRIP.x1 + 4]) {
      const p = P(x, 5, z); if (!p) continue;
      const r = clamp(p.s * 1.5, 1.2, 6);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
      glow.addColorStop(0, 'rgba(255,190,90,0.95)'); glow.addColorStop(1, 'rgba(255,190,90,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, r * 4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
  }
  // Big direction arrow painted at the threshold.
  poly(P, [[140, 2.8, STRIP.z0 + 120], [118, 2.8, STRIP.z0 + 66], [132, 2.8, STRIP.z0 + 66],
           [132, 2.8, STRIP.z0 + 18], [148, 2.8, STRIP.z0 + 18], [148, 2.8, STRIP.z0 + 66],
           [162, 2.8, STRIP.z0 + 66]], 'rgba(224,49,49,0.8)');
}
function drawTrees(P) {
  const cell = 46, ext = 1150;
  const cx = Math.round(S.x / cell), cz = Math.round(S.z / cell);
  const trees = [];
  for (let i = cx - 25; i <= cx + 25; i++) for (let j = cz - 25; j <= cz + 25; j++) {
    if (hash(i, j) < 0.42) continue;
    const x = i * cell + hash(i, j + 50) * 34, z = j * cell + hash(i + 50, j) * 34;
    const h = heightAt(x, z);
    if (h < 55 || h > 300 || lakeFactor(x, z) > 0.4) continue;
    const d = Math.hypot(x - S.x, z - S.z);
    if (d > ext) continue;
    trees.push({ x, z, h, d, s: 0.8 + hash(i, j + 9) * 0.7 });
  }
  trees.sort((a, b) => b.d - a.d);
  for (const t of trees) {
    const base = P(t.x, t.h, t.z), top = P(t.x, t.h + 17 * t.s, t.z);
    if (!base || !top) continue;
    const wdt = clamp(base.s * 5.2 * t.s, 1, 42);
    ctx.fillStyle = t.d > 700 ? 'rgba(38,78,84,0.85)' : '#173f3a';
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(base.x - wdt, base.y); ctx.lineTo(base.x + wdt, base.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(235,246,252,0.75)'; // snow cap
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(top.x - wdt * 0.34, top.y + (base.y - top.y) * 0.34);
    ctx.lineTo(top.x + wdt * 0.34, top.y + (base.y - top.y) * 0.34);
    ctx.closePath(); ctx.fill();
  }
}
function drawCabins(P) {
  for (const c of CABINS) {
    const p = P(c.x, c.y, c.z); if (!p || p.d > 1500) continue;
    const wdt = clamp(p.s * 13, 2, 90), hgt = wdt * 0.62;
    ctx.fillStyle = '#4a3226';
    ctx.fillRect(p.x - wdt / 2, p.y - hgt, wdt, hgt);
    ctx.fillStyle = '#e8f2f8'; // snowy roof
    ctx.beginPath();
    ctx.moveTo(p.x - wdt * 0.62, p.y - hgt); ctx.lineTo(p.x, p.y - hgt * 1.55);
    ctx.lineTo(p.x + wdt * 0.62, p.y - hgt); ctx.closePath(); ctx.fill();
    ctx.fillStyle = `rgba(255,${180 + c.warm * 40},90,0.95)`; // lit windows
    const ww = Math.max(1.4, wdt * 0.14);
    ctx.fillRect(p.x - wdt * 0.3, p.y - hgt * 0.62, ww, ww);
    ctx.fillRect(p.x + wdt * 0.14, p.y - hgt * 0.62, ww, ww);
    if (p.d < 800) { // chimney smoke
      ctx.fillStyle = 'rgba(220,232,242,0.35)';
      for (let i = 0; i < 3; i++) {
        const yy = p.y - hgt * 1.6 - i * wdt * 0.22 - (S.t * 7 + c.x) % (wdt * 0.22);
        ctx.beginPath(); ctx.arc(p.x + wdt * 0.26 + i * 3, yy, wdt * (0.1 + i * 0.05), 0, TAU); ctx.fill();
      }
    }
  }
}
function drawThermals(P) {
  for (const th of THERMALS) {
    const base = P(th.x, heightAt(th.x, th.z) + 4, th.z);
    if (!base || base.d > 1700) continue;
    for (let i = 0; i < 5; i++) {
      const yy = ((S.t * 26 + i * 62 + th.x) % 310);
      const p = P(th.x + Math.sin(yy * 0.05 + S.t) * 16, heightAt(th.x, th.z) + 12 + yy, th.z);
      if (!p) continue;
      const r = clamp(p.s * (10 + yy * 0.05), 2, 64);
      ctx.strokeStyle = `rgba(150,255,205,${0.20 * (1 - yy / 330)})`;
      ctx.lineWidth = clamp(p.s * 1.6, 1, 5);
      ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.32, 0, 0, TAU); ctx.stroke();
    }
  }
}
function drawRings(P) {
  const next = RINGS.find((r) => !r.got);
  for (const r of RINGS) {
    if (r.got) continue;
    const isNext = r === next;
    const pulse = 1 + Math.sin(S.t * 3.2) * 0.035;
    ctx.beginPath();
    let started = false, any = false;
    for (let a = 0; a <= TAU + 0.01; a += TAU / 42) {
      // Ring plane faces the course direction (roughly north).
      const p = P(r.x + Math.cos(a) * r.r * pulse, r.y + Math.sin(a) * r.r * pulse, r.z);
      if (!p) { started = false; continue; }
      any = true;
      started ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      started = true;
    }
    if (!any) continue;
    ctx.strokeStyle = isNext ? 'rgba(255,196,64,0.28)' : 'rgba(120,255,205,0.20)';
    ctx.lineWidth = isNext ? 15 : 9; ctx.stroke();
    ctx.strokeStyle = isNext ? '#ffc440' : '#59f2c0';
    ctx.lineWidth = isNext ? 5.5 : 3.5; ctx.stroke();
    const c = P(r.x, r.y, r.z);
    if (c && isNext) {
      ctx.fillStyle = '#ffe9b0';
      ctx.font = '700 17px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(Math.hypot(S.x - r.x, S.z - r.z))} m`, c.x, c.y - r.r * c.s - 16);
    }
  }
}

// ------------------------------------------------------------- aircraft art
function drawGliderChase() {
  const cx = W / 2, cy = H * 0.60 + Math.sin(S.t * 2.1) * 3;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-S.roll * 0.86);
  const wing = (dir) => {
    ctx.beginPath();
    ctx.moveTo(dir * 26, -6); ctx.lineTo(dir * 308, -34); ctx.lineTo(dir * 322, -22);
    ctx.lineTo(dir * 40, 16); ctx.closePath();
    const g = ctx.createLinearGradient(0, -36, 0, 18);
    g.addColorStop(0, '#fdfdfd'); g.addColorStop(1, '#c9d6e2');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(30,60,90,0.45)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#d92b2b'; // red wingtip
    ctx.beginPath();
    ctx.moveTo(dir * 262, -29); ctx.lineTo(dir * 308, -34); ctx.lineTo(dir * 322, -22);
    ctx.lineTo(dir * 272, -14); ctx.closePath(); ctx.fill();
    ctx.fillStyle = dir < 0 ? '#ff4444' : '#33ff88'; // nav lights
    ctx.beginPath(); ctx.arc(dir * 316, -26, 5, 0, TAU); ctx.fill();
  };
  wing(-1); wing(1);
  // Tailplane + fin
  ctx.fillStyle = '#eef4fa';
  ctx.beginPath(); ctx.moveTo(-72, 44); ctx.lineTo(72, 44); ctx.lineTo(58, 58); ctx.lineTo(-58, 58); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d92b2b';
  ctx.beginPath(); ctx.moveTo(-7, 8); ctx.lineTo(7, 8); ctx.lineTo(10, 52); ctx.lineTo(-10, 52); ctx.closePath(); ctx.fill();
  // Fuselage (seen from behind-above) + canopy with lit rim
  const fg = ctx.createLinearGradient(-30, 0, 30, 0);
  fg.addColorStop(0, '#b9c9d8'); fg.addColorStop(0.5, '#ffffff'); fg.addColorStop(1, '#a9bccd');
  ctx.fillStyle = fg;
  ctx.beginPath(); ctx.ellipse(0, 16, 27, 58, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(30,60,90,0.4)'; ctx.stroke();
  const cg = ctx.createLinearGradient(0, -46, 0, 6);
  cg.addColorStop(0, '#bfe9ff'); cg.addColorStop(0.55, '#2d6f9e'); cg.addColorStop(1, '#123a5c');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.ellipse(0, -22, 19, 30, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-7, -34, 6, 13, -0.35, 0, TAU); ctx.fill();
  ctx.fillStyle = '#d92b2b';
  ctx.fillRect(-27, 30, 54, 7); // cheatline
  ctx.restore();
}
function gauge(x, y, r, label, frac, text, colour = '#ffd98a') {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = '#0a1622'; ctx.fill();
  ctx.strokeStyle = '#3d5a73'; ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,217,138,0.25)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(x, y, r - 7, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    ctx.strokeStyle = '#cfe3f2'; ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.3;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 13), y + Math.sin(a) * (r - 13));
    ctx.lineTo(x + Math.cos(a) * (r - 6), y + Math.sin(a) * (r - 6));
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = colour; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (r - 15), y + Math.sin(a) * (r - 15)); ctx.stroke();
  ctx.fillStyle = '#e8f4fc'; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#9fc6dd'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r * 0.52);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 17px system-ui, sans-serif';
  ctx.fillText(text, x, y + r * 0.52 + 19);
}
function drawCockpit() {
  // Canopy frame + glareshield
  ctx.strokeStyle = 'rgba(10,24,38,0.92)'; ctx.lineWidth = 26;
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.52, W * 0.56, H * 0.62, 0, Math.PI, TAU); ctx.stroke();
  const dashY = H * 0.735;
  const g = ctx.createLinearGradient(0, dashY, 0, H);
  g.addColorStop(0, '#1b2f42'); g.addColorStop(1, '#08131f');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, dashY + 44);
  ctx.quadraticCurveTo(W / 2, dashY - 58, W, dashY + 44);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,235,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  // Six backlit instruments
  const altFt = Math.max(0, Math.round((S.y - heightAt(S.x, S.z)) * 3.281));
  const spdKt = Math.round(S.speed * 1.944);
  const hdg = Math.round(((S.heading * 180 / Math.PI) % 360 + 360) % 360);
  gauge(W * 0.30, dashY + 92, 62, 'AIRSPEED KT', spdKt / 140, String(spdKt));
  gauge(W * 0.415, dashY + 78, 54, 'ALTIMETER FT', (altFt % 1000) / 1000, String(altFt));
  gauge(W * 0.585, dashY + 78, 54, 'VARIO M/S', (S.vario + 6) / 12, S.vario.toFixed(1), S.vario > 0.4 ? '#59f2c0' : '#ffd98a');
  gauge(W * 0.70, dashY + 92, 62, 'HEADING', hdg / 360, String(hdg).padStart(3, '0') + '°');
  // Artificial horizon, centre
  const hx = W / 2, hy = dashY + 86, hr = 58;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.clip();
  ctx.translate(hx, hy); ctx.rotate(-S.roll);
  const off = clamp(S.pitch * 90, -34, 34);
  ctx.fillStyle = '#2d7db8'; ctx.fillRect(-hr - 8, -hr - 8 + off, (hr + 8) * 2, hr + 8);
  ctx.fillStyle = '#7a5a38'; ctx.fillRect(-hr - 8, off, (hr + 8) * 2, hr + 8);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-hr - 8, off - 1.5, (hr + 8) * 2, 3);
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU);
  ctx.strokeStyle = '#3d5a73'; ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(hx - 34, hy); ctx.lineTo(hx - 10, hy); ctx.lineTo(hx, hy + 9);
  ctx.lineTo(hx + 10, hy); ctx.lineTo(hx + 34, hy); ctx.stroke();
  ctx.fillStyle = '#9fc6dd'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', hx, hy + hr + 18);
  // Warning / status lamps
  const lamps = [
    ['STALL', S.speed < 16.5, '#ff4444'], ['THERMAL', S.inThermal, '#59f2c0'],
    ['BRAKE', !!keys[' '], '#ffc440'], ['GEAR', true, '#59f2c0'],
  ];
  lamps.forEach(([label, on, col], i) => {
    const x = W * 0.155 + i * 8, y = dashY + 62 + i * 34;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, TAU);
    ctx.fillStyle = on ? col : 'rgba(90,120,145,0.4)'; ctx.fill();
    if (on) { ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.fill(); ctx.shadowBlur = 0; }
    ctx.fillStyle = '#cfe3f2'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(label, x + 15, y + 4);
  });
  // Stick that moves with your inputs
  const sx = W / 2 + S.roll * 46, sy = H - 26;
  ctx.strokeStyle = '#0a1622'; ctx.lineWidth = 15; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(W / 2, H + 6); ctx.lineTo(sx, sy - 58); ctx.stroke();
  ctx.fillStyle = '#d92b2b'; ctx.beginPath(); ctx.arc(sx, sy - 64, 13, 0, TAU); ctx.fill();
}

// ----------------------------------------------------------------------- HUD
function tape(x, label, value, unit, frac, colour) {
  const y0 = H * 0.30, y1 = H * 0.70;
  ctx.fillStyle = 'rgba(6,20,34,0.62)';
  ctx.beginPath(); ctx.roundRect(x - 37, y0 - 34, 74, y1 - y0 + 68, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(150,210,240,0.4)'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.fillStyle = '#9fc6dd'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(label, x, y0 - 14);
  for (let i = 0; i <= 10; i++) {
    const y = y1 - i / 10 * (y1 - y0);
    ctx.strokeStyle = 'rgba(210,235,250,0.65)'; ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.1;
    ctx.beginPath(); ctx.moveTo(x - (i % 5 === 0 ? 20 : 12), y); ctx.lineTo(x + (i % 5 === 0 ? 20 : 12), y); ctx.stroke();
  }
  const y = y1 - clamp(frac, 0, 1) * (y1 - y0);
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.moveTo(x - 30, y); ctx.lineTo(x - 14, y - 9); ctx.lineTo(x - 14, y + 9); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x + 30, y); ctx.lineTo(x + 14, y - 9); ctx.lineTo(x + 14, y + 9); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText(value, x, y1 + 30);
  ctx.fillStyle = '#9fc6dd'; ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText(unit, x, y1 + 46);
}
function drawHUD() {
  const altFt = Math.max(0, Math.round((S.y - heightAt(S.x, S.z)) * 3.281));
  const spdKt = Math.round(S.speed * 1.944);
  const hdg = ((S.heading * 180 / Math.PI) % 360 + 360) % 360;
  tape(72, 'SPEED', String(spdKt), 'KNOTS', spdKt / 140, S.speed < 16.5 ? '#ff5544' : '#59f2c0');
  tape(W - 72, 'ALTITUDE', String(altFt), 'FEET AGL', altFt / 3000, '#ffc440');
  // Heading ribbon
  const rw = 430, rx = W / 2 - rw / 2, ry = 26;
  ctx.fillStyle = 'rgba(6,20,34,0.62)';
  ctx.beginPath(); ctx.roundRect(rx, ry, rw, 46, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(150,210,240,0.4)'; ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.roundRect(rx, ry, rw, 46, 10); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -70; d <= 70; d += 5) {
    const deg = Math.round((hdg + d) / 5) * 5;
    const x = W / 2 + (deg - hdg) * 3.1;
    const norm = ((deg % 360) + 360) % 360;
    ctx.strokeStyle = 'rgba(210,235,250,0.8)'; ctx.lineWidth = norm % 45 === 0 ? 2.4 : 1.1;
    ctx.beginPath(); ctx.moveTo(x, ry + 30); ctx.lineTo(x, ry + (norm % 45 === 0 ? 16 : 23)); ctx.stroke();
    if (names[norm]) {
      ctx.fillStyle = norm === 0 ? '#ffc440' : '#e8f4fc';
      ctx.font = '800 16px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(names[norm], x, ry + 15);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffc440';
  ctx.beginPath(); ctx.moveTo(W / 2 - 8, ry + 46); ctx.lineTo(W / 2 + 8, ry + 46); ctx.lineTo(W / 2, ry + 34); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = '800 17px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(hdg)).padStart(3, '0') + '°', W / 2, ry + 64);
  // Score block
  ctx.fillStyle = 'rgba(6,20,34,0.62)';
  const scoreY = S.camera === 'cockpit' ? 88 : H - 74;
  ctx.beginPath(); ctx.roundRect(W / 2 - 215, scoreY, 430, 54, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(150,210,240,0.4)'; ctx.stroke();
  const mm = String(Math.floor(S.time / 60)).padStart(2, '0'), ss = String(Math.floor(S.time % 60)).padStart(2, '0');
  ctx.fillStyle = '#ffffff'; ctx.font = '800 21px system-ui, sans-serif';
  ctx.fillText(`SCORE ${S.score}   ·   RINGS ${S.rings}/10   ·   ${mm}:${ss}   ·   VARIO ${S.vario >= 0 ? '+' : ''}${S.vario.toFixed(1)} m/s`, W / 2, scoreY + 34);
  if (S.msgT > 0 && S.msg) {
    ctx.font = '800 27px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(4,16,28,0.55)';
    const wdt = ctx.measureText(S.msg).width + 44;
    const msgY = S.camera === 'cockpit' ? 152 : 104;
    ctx.beginPath(); ctx.roundRect(W / 2 - wdt / 2, msgY, wdt, 46, 12); ctx.fill();
    ctx.fillStyle = '#ffe9b0'; ctx.fillText(S.msg, W / 2, msgY + 32);
  }
  // Next-ring pointer
  const next = RINGS.find((r) => !r.got);
  if (next && S.mode === 'flying') {
    const bearing = Math.atan2(next.x - S.x, next.z - S.z);
    const rel = angNorm(bearing - S.heading);
    const px = W / 2 + Math.sin(rel) * 150, py = 196 - Math.cos(rel) * 8;
    ctx.save(); ctx.translate(px, py); ctx.rotate(rel);
    ctx.fillStyle = '#ffc440';
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(10, 9); ctx.lineTo(0, 3); ctx.lineTo(-10, 9); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffe9b0'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('NEXT RING', px, py + 30);
  }
  if (S.camera === 'chase') drawMinimap();
}
function drawMinimap() {
  const mx = W - 180, my = H - 166, mw = 150, mh = 150;
  ctx.fillStyle = 'rgba(6,20,34,0.66)';
  ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(150,210,240,0.45)'; ctx.stroke();
  const toMap = (x, z) => [mx + (x + 900) / 1800 * mw, my + mh - (z + 1100) / 3400 * mh];
  const [lx, ly] = toMap(LAKE.x, LAKE.z);
  ctx.fillStyle = 'rgba(140,205,235,0.85)';
  ctx.beginPath(); ctx.ellipse(lx, ly, LAKE.rx / 1800 * mw, LAKE.rz / 3400 * mh, 0, 0, TAU); ctx.fill();
  const [sx0, sy0] = toMap(140, STRIP.z0), [sx1, sy1] = toMap(140, STRIP.z1);
  ctx.strokeStyle = '#d92b2b'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx0, sy0); ctx.lineTo(sx1, sy1); ctx.stroke();
  for (const r of RINGS) {
    const [x, y] = toMap(r.x, r.z);
    ctx.strokeStyle = r.got ? 'rgba(120,150,170,0.5)' : '#ffc440'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.stroke();
  }
  const [px, py] = toMap(S.x, S.z);
  ctx.save(); ctx.translate(px, py); ctx.rotate(S.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 2.5); ctx.lineTo(-5.5, 6); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#9fc6dd'; ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('VALLEY MAP', mx + 10, my + 17);
}
function overlay(title, lines, accent = '#59f2c0') {
  ctx.fillStyle = 'rgba(4,14,26,0.58)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = accent; ctx.font = '900 76px system-ui, sans-serif';
  ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 18;
  ctx.fillText(title, W / 2, H * 0.34);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#eaf6fd'; ctx.font = '600 24px system-ui, sans-serif';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.34 + 56 + i * 36));
}
function render() {
  ctx.save();
  if (S.shake > 0) {
    ctx.translate((Math.random() - 0.5) * 16 * S.shake, (Math.random() - 0.5) * 12 * S.shake);
    S.shake = Math.max(0, S.shake - 0.02);
  }
  drawSky();
  const cam = camera();
  drawWorld(projector(cam));
  if (S.camera === 'chase') drawGliderChase(); else drawCockpit();
  ctx.restore();
  drawHUD();
  if (S.mode === 'title') overlay('FROSTLINE', [
    'Aurora Glider Post — no engine, just height, speed and nerve.',
    'Thread the ten aurora rings up the valley, ride the green thermals,',
    'then land on the red-marked ice strip on the frozen lake.',
    '',
    'A/D or mouse bank · W/S pitch · Space airbrake · C camera',
    'Press Enter or click to fly',
  ]);
  else if (S.mode === 'paused') overlay('PAUSED', ['Press P to keep flying · R to restart'], '#ffc440');
  else if (S.mode === 'landed') overlay('TOUCHDOWN', [
    S.grade, `Score ${S.score} · Rings ${S.rings}/10 · Time ${Math.round(S.time)} s`,
    'Press R or Enter to fly again',
  ]);
  else if (S.mode === 'crashed') overlay('DOWN IN THE SNOW', [
    S.msg, `Score ${S.score} · Rings ${S.rings}/10`, 'Press R or Enter to try again',
  ], '#ff7755');
}

// ------------------------------------------------------------- shot poses
const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  const poses = {
    cover:   { x: 6, y: 302, z: -780, heading: -0.03, pitch: -0.03, roll: -0.26, speed: 38, camera: 'chase', rings: 0, score: 0, time: 12 },
    cockpit: { x: 20, y: 345, z: 260, heading: -0.04, pitch: -0.02, roll: 0.18, speed: 36, camera: 'cockpit', rings: 3, score: 2480, time: 104 },
    aurora:  { x: -430, y: 470, z: 1020, heading: 0.38, pitch: 0.02, roll: 0.44, speed: 41, camera: 'chase', rings: 7, score: 5620, time: 208 },
    lake:    { x: 128, y: 150, z: 250, heading: 0.02, pitch: -0.10, roll: -0.08, speed: 29, camera: 'chase', rings: 9, score: 7410, time: 264 },
  };
  const p = poses[shot] || poses.cover;
  Object.assign(S, p, { mode: 'flying', vario: shot === 'aurora' ? 2.8 : -0.9, inThermal: shot === 'aurora' });
  RINGS.forEach((r, i) => { r.got = i < p.rings; });
  S.msg = shot === 'lake' ? 'Final approach — ice strip ahead' : shot === 'aurora' ? 'Thermal! Climbing at +2.8 m/s' : '';
  S.msgT = S.msg ? 99 : 0;
  S.t = 14.5; // fixed aurora phase for reproducible screenshots
  statusEl.style.display = 'none';
}

// ---------------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!shot) { S.t += dt; step(dt); } else S.t += dt * 0.25; // shot poses stay frozen
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
