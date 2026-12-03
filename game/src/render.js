// render.js — everything the eye sees, drawn on one canvas.
//
// The camera follows the player and rotates so the player's car always
// points up the screen, the way classic top-down racers do. The world is
// drawn in metres (1 unit = 1 px at zoom 1); the HUD lives in DOM above
// the canvas so its text stays crisp in screenshots.

import { nearestSample } from './track.js';

// Decorations are placed once per track from a seeded RNG, so the scenery
// never moves between runs. Items sit clear of the asphalt.
export function buildDecor(track, rand) {
  const items = [];
  const xs = track.samples.map((s) => s.x);
  const ys = track.samples.map((s) => s.y);
  const minX = Math.min(...xs) - 220;
  const maxX = Math.max(...xs) + 220;
  const minY = Math.min(...ys) - 220;
  const maxY = Math.max(...ys) + 220;
  let placed = 0;
  let guard = 0;
  while (placed < 46 && guard < 600) {
    guard += 1;
    const x = minX + rand() * (maxX - minX);
    const y = minY + rand() * (maxY - minY);
    const near = nearestSample(track, x, y, -1);
    if (near.dist < track.halfWidth + 26) continue;
    const kind = track.theme === 'night'
      ? (rand() < 0.55 ? 'container' : rand() < 0.75 ? 'crane' : 'lamp')
      : (rand() < 0.5 ? 'tree' : rand() < 0.75 ? 'rock' : 'bush');
    items.push({ kind, x, y, r: 8 + rand() * 16, rot: rand() * Math.PI * 2 });
    placed += 1;
  }
  return { items, bounds: { minX, maxX, minY, maxY } };
}

function trackPath(ctx, track) {
  ctx.beginPath();
  ctx.moveTo(track.samples[0].x, track.samples[0].y);
  for (let i = 1; i < track.samples.length; i += 1) {
    ctx.lineTo(track.samples[i].x, track.samples[i].y);
  }
  ctx.closePath();
}

function drawBackground(ctx, track, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (track.theme === 'night') {
    g.addColorStop(0, '#0b1026');
    g.addColorStop(1, '#131a3a');
  } else {
    g.addColorStop(0, '#ff9a56');
    g.addColorStop(0.55, '#ffb26b');
    g.addColorStop(1, '#e8c07a');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Sun glow (Ember Coast) or harbour moon glow (Neon Docks).
  const glow = ctx.createRadialGradient(w * 0.78, h * 0.16, 10, w * 0.78, h * 0.16, 260);
  if (track.theme === 'night') {
    glow.addColorStop(0, 'rgba(190,210,255,0.5)');
    glow.addColorStop(1, 'rgba(190,210,255,0)');
  } else {
    glow.addColorStop(0, 'rgba(255,236,180,0.85)');
    glow.addColorStop(1, 'rgba(255,236,180,0)');
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
}

function drawDecor(ctx, track, decor) {
  for (const item of decor.items) {
    ctx.save();
    ctx.translate(item.x, item.y);
    if (item.kind === 'tree') {
      ctx.fillStyle = '#2f7a3d';
      ctx.beginPath();
      ctx.arc(0, 0, item.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3f9a4e';
      ctx.beginPath();
      ctx.arc(-item.r * 0.3, -item.r * 0.3, item.r * 0.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.kind === 'rock') {
      ctx.fillStyle = '#8a7a66';
      ctx.beginPath();
      ctx.arc(0, 0, item.r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.kind === 'bush') {
      ctx.fillStyle = '#5c8a3a';
      ctx.beginPath();
      ctx.arc(0, 0, item.r * 0.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.kind === 'container') {
      ctx.rotate(item.rot);
      ctx.fillStyle = ['#c94f4f', '#4f7ec9', '#c9a44f', '#4fc98a'][Math.floor(item.r) % 4];
      ctx.fillRect(-item.r, -item.r * 0.5, item.r * 2, item.r);
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.strokeRect(-item.r, -item.r * 0.5, item.r * 2, item.r);
    } else if (item.kind === 'crane') {
      ctx.strokeStyle = '#f0b429';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -item.r * 2.4);
      ctx.lineTo(item.r * 1.6, -item.r * 2.4);
      ctx.stroke();
    } else if (item.kind === 'lamp') {
      ctx.fillStyle = 'rgba(255,220,130,0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,220,130,0.18)';
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  // Grandstand beside the start straight, both tracks.
  const s = track.samples[0];
  ctx.save();
  ctx.translate(s.x + s.nx * (track.halfWidth + 46), s.y + s.ny * (track.halfWidth + 46));
  ctx.rotate(Math.atan2(s.ty, s.tx));
  ctx.fillStyle = track.theme === 'night' ? '#232c52' : '#7a4a2b';
  ctx.fillRect(-42, -16, 84, 32);
  ctx.fillStyle = track.theme === 'night' ? '#2f3a68' : '#96603a';
  for (let i = 0; i < 4; i += 1) ctx.fillRect(-38 + i * 20, -12, 16, 24);
  ctx.restore();
}

function drawTrackSurface(ctx, track) {
  // Curb edge, then asphalt, then centre dashes.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  trackPath(ctx, track);
  ctx.strokeStyle = track.theme === 'night' ? '#1c2342' : '#b8433a';
  ctx.lineWidth = track.halfWidth * 2 + 12;
  ctx.stroke();
  trackPath(ctx, track);
  ctx.strokeStyle = track.theme === 'night' ? '#2b2f45' : '#3d3d4a';
  ctx.lineWidth = track.halfWidth * 2;
  ctx.stroke();
  // Centre dashes.
  ctx.strokeStyle = track.theme === 'night' ? 'rgba(240,180,41,0.75)' : 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 26]);
  trackPath(ctx, track);
  ctx.stroke();
  ctx.setLineDash([]);
  // Start / finish: a checkered band across the track at sample 0.
  const s = track.samples[0];
  const steps = 8;
  for (let i = 0; i < steps; i += 1) {
    const across = -track.halfWidth + (i + 0.5) * (track.halfWidth * 2 / steps);
    const cx = s.x + s.nx * across;
    const cy = s.y + s.ny * across;
    ctx.fillStyle = i % 2 === 0 ? '#f5f5f5' : '#141414';
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(s.ty, s.tx));
    ctx.fillRect(-5, -(track.halfWidth * 2 / steps) / 2, 10, track.halfWidth * 2 / steps);
    ctx.restore();
  }
  // Checkpoint gates: small chevrons on the asphalt, in order.
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (const gi of track.gates) {
    const g = track.samples[gi];
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(Math.atan2(g.ty, g.tx));
    ctx.beginPath();
    ctx.moveTo(-6, -track.halfWidth + 8);
    ctx.lineTo(6, -track.halfWidth + 8);
    ctx.lineTo(0, -track.halfWidth + 18);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-6, track.halfWidth - 8);
    ctx.lineTo(6, track.halfWidth - 8);
    ctx.lineTo(0, track.halfWidth - 18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawSkids(ctx, skids) {
  ctx.strokeStyle = 'rgba(20,20,24,0.5)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (const s of skids) {
    ctx.globalAlpha = Math.max(0, s.life);
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawParticles(ctx, particles) {
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life) * 0.45;
    ctx.fillStyle = '#cfcfd6';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHeadlights(ctx, car, track) {
  if (track.theme !== 'night') return;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const nx = -fy;
  const ny = fx;
  const grad = ctx.createLinearGradient(
    car.x + fx * 8, car.y + fy * 8,
    car.x + fx * 150, car.y + fy * 150,
  );
  grad.addColorStop(0, 'rgba(255,244,190,0.35)');
  grad.addColorStop(1, 'rgba(255,244,190,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(car.x + fx * 8 + nx * 4, car.y + fy * 8 + ny * 4);
  ctx.lineTo(car.x + fx * 150 + nx * 34, car.y + fy * 150 + ny * 34);
  ctx.lineTo(car.x + fx * 150 - nx * 34, car.y + fy * 150 - ny * 34);
  ctx.lineTo(car.x + fx * 8 - nx * 4, car.y + fy * 8 - ny * 4);
  ctx.closePath();
  ctx.fill();
}

function drawCar(ctx, car, isPlayer) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.heading);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.roundRect(-8, -5, 17, 11, 4);
  ctx.fill();
  // Body: a rounded wedge, nose to the right.
  ctx.fillStyle = car.def.color;
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.lineTo(5, -5.5);
  ctx.lineTo(-7, -5.5);
  ctx.quadraticCurveTo(-9, 0, -7, 5.5);
  ctx.lineTo(5, 5.5);
  ctx.closePath();
  ctx.fill();
  // Accent stripe and cockpit.
  ctx.fillStyle = car.def.accent;
  ctx.fillRect(-2, -5.5, 3, 11);
  ctx.fillStyle = '#101418';
  ctx.beginPath();
  ctx.roundRect(-1, -3.4, 5, 6.8, 2);
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#0c0c0e';
  ctx.fillRect(4, -6.6, 4, 2.2);
  ctx.fillRect(4, 4.4, 4, 2.2);
  ctx.fillRect(-6, -6.6, 4, 2.2);
  ctx.fillRect(-6, 4.4, 4, 2.2);
  // Player marker.
  if (isPlayer) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(-4, -19);
    ctx.lineTo(4, -19);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// The world view. `state` carries track, decor, cars, player index,
// particles, skid marks and camera shake.
export function drawWorld(ctx, state, w, h) {
  const { track, decor, cars, playerIndex, particles, skids } = state;
  const player = cars[playerIndex];
  drawBackground(ctx, track, w, h);
  ctx.save();
  // Camera: player centred, heading up, plus a decaying shake offset.
  const shake = state.shake || 0;
  const sx = (Math.random() - 0.5) * shake;
  const sy = (Math.random() - 0.5) * shake;
  ctx.translate(w / 2 + sx, h / 2 + sy);
  ctx.rotate(-Math.PI / 2 - player.heading);
  ctx.translate(-player.x, -player.y);
  drawDecor(ctx, track, decor);
  drawTrackSurface(ctx, track);
  drawSkids(ctx, skids);
  drawParticles(ctx, particles);
  for (let i = 0; i < cars.length; i += 1) {
    drawHeadlights(ctx, cars[i], track);
    drawCar(ctx, cars[i], i === playerIndex);
  }
  ctx.restore();
  // Speed lines at high speed, in screen space.
  const kmh = player.speed * 3.6;
  if (kmh > 165) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i += 1) {
      const y = ((i * 137 + Math.floor(performance.now() / 16)) % 800);
      const x = i % 2 === 0 ? 14 : w - 40;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 46);
      ctx.stroke();
    }
  }
}

// The whole circuit at once, for the track-overview screenshot pose.
export function drawOverview(ctx, state, w, h) {
  const { track, decor, cars, playerIndex, particles, skids } = state;
  drawBackground(ctx, track, w, h);
  const xs = track.samples.map((s) => s.x);
  const ys = track.samples.map((s) => s.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.min(w / (maxX - minX + 120), h / (maxY - minY + 120));
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-(minX + maxX) / 2, -(minY + maxY) / 2);
  drawDecor(ctx, track, decor);
  drawTrackSurface(ctx, track);
  drawSkids(ctx, skids);
  drawParticles(ctx, particles);
  for (let i = 0; i < cars.length; i += 1) {
    drawHeadlights(ctx, cars[i], track);
    drawCar(ctx, cars[i], i === playerIndex);
  }
  ctx.restore();
}

// Minimap: the track outline with a dot per car (player in white).
export function drawMinimap(canvas, track, cars, playerIndex) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const xs = track.samples.map((s) => s.x);
  const ys = track.samples.map((s) => s.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.min((w - 16) / (maxX - minX), (h - 16) / (maxY - minY));
  const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
  const oy = (h - (maxY - minY) * scale) / 2 - minY * scale;
  ctx.beginPath();
  ctx.moveTo(track.samples[0].x * scale + ox, track.samples[0].y * scale + oy);
  for (let i = 1; i < track.samples.length; i += 1) {
    ctx.lineTo(track.samples[i].x * scale + ox, track.samples[i].y * scale + oy);
  }
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 4;
  ctx.stroke();
  for (let i = 0; i < cars.length; i += 1) {
    ctx.fillStyle = i === playerIndex ? '#ffffff' : cars[i].def.color;
    ctx.beginPath();
    ctx.arc(cars[i].x * scale + ox, cars[i].y * scale + oy, i === playerIndex ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
  }
}
