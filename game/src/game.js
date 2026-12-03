// game.js — the race itself: state machine, loop, HUD, autotest, poses.
//
// Phases: title -> countdown -> racing -> results (pause overlays racing).
// The player drives with arrows/WASD; menus are clickable. In autotest
// mode (?autotest=1&seed=N) the autopilot drives the player and the whole
// race is simulated synchronously, twice, so determinism is proven in the
// page itself and the verdict lands in #test-result as JSON.

import { buildAllTracks, nearestSample } from './track.js';
import { CARS, makeCar, stepCar, collideCars, inSlipstream } from './physics.js';
import { makeDriver, driveAI } from './ai.js';
import { makeAudio } from './audio.js';
import { buildDecor, drawWorld, drawOverview, drawMinimap } from './render.js';
import { mulberry32, seededShuffle } from './rng.js';

const LAPS = 3;
const DT = 1 / 60;
const TOTAL_CARS = 4;

const fmtTime = (t) => {
  if (t === null || t === undefined || !Number.isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
};

const fmtKmh = (speed) => `${Math.round(Math.abs(speed) * 3.6)}`;

function raceRank(cars) {
  // Best first: most laps, then most progress along the current lap.
  return cars
    .map((c, i) => ({ i, lap: c.lap, progress: c.progress }))
    .sort((a, b) => (b.lap - a.lap) || (b.progress - a.progress));
}

export function bootGame() {
  const params = new URLSearchParams(window.location.search);
  const seed = Number(params.get('seed') || 7) >>> 0;
  const autotest = params.get('autotest') === '1';
  const shot = params.get('shot') || '';
  // In autotest and screenshot poses nobody holds the keyboard, so the
  // autopilot drives the player there too; in a real game the player does.
  const autoPilot = autotest || shot !== '';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const minimap = document.getElementById('minimap');
  const hud = {
    lap: document.getElementById('hud-lap'),
    pos: document.getElementById('hud-pos'),
    speed: document.getElementById('hud-speed'),
    time: document.getElementById('hud-time'),
    best: document.getElementById('hud-best'),
    msg: document.getElementById('hud-msg'),
  };
  const overlay = document.getElementById('overlay');
  const testResult = document.getElementById('test-result');
  const audio = makeAudio();

  const tracks = buildAllTracks();
  let trackIndex = 0;
  let carIndex = 1; // Falcon GT by default: the fast one.
  let track = tracks[trackIndex];
  let decor = buildDecor(track, mulberry32(seed + 101));
  let cars = [];
  let drivers = [];
  let phase = 'title';
  let raceTime = 0;
  let countdownT = 0;
  let countdownStep = -1;
  let shake = 0;
  let skids = [];
  let particles = [];
  let rand = mulberry32(seed);
  let resultsAt = null;
  let errors = [];
  window.addEventListener('error', (e) => errors.push(String(e.message || e.error)));

  // ---- Grid ---------------------------------------------------------------
  function spawnCars() {
    const n = track.samples.length;
    const spacing = track.length / n;
    // The player starts on pole (slot 0); the three rivals take the other
    // car models, in a seeded order, on the rows behind.
    const rivalDefs = seededShuffle(CARS.filter((c) => c.id !== CARS[carIndex].id), mulberry32(seed + 7));
    const slotDefs = [CARS[carIndex], ...rivalDefs];
    cars = [];
    for (let slot = 0; slot < TOTAL_CARS; slot += 1) {
      const idx = (n - 12 - slot * 7 + n) % n;
      const s = track.samples[idx];
      const lateral = slot % 2 === 0 ? -20 : 20;
      const x = s.x + s.nx * lateral;
      const y = s.y + s.ny * lateral;
      const heading = Math.atan2(s.ty, s.tx);
      const car = makeCar(slotDefs[slot], x, y, heading);
      const near = nearestSample(track, x, y, -1);
      car.nearestIndex = near.index;
      car.progress = -(n - idx) * spacing;
      car.lapStartTime = 0;
      cars.push(car);
    }
    drivers = cars.map((car, i) => makeDriver(car, i === 0 ? 1 : [0.97, 0.99, 1.0][(i - 1) % 3]));
    rand = mulberry32(seed);
  }

  // ---- Race flow ----------------------------------------------------------
  function startRace() {
    track = tracks[trackIndex];
    decor = buildDecor(track, mulberry32(seed + 101));
    spawnCars();
    raceTime = 0;
    countdownT = 0;
    countdownStep = -1;
    shake = 0;
    skids = [];
    particles = [];
    resultsAt = null;
    phase = 'countdown';
    audio.unlock();
    audio.countdown();
    showOverlay('countdown');
  }

  function finishRace() {
    phase = 'results';
    audio.finish();
    showOverlay('results');
  }

  // ---- Input ---------------------------------------------------------------
  const keys = {};
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    keys[e.key.toLowerCase()] = true;
    audio.unlock();
    if (e.key === 'Enter' && (phase === 'title' || phase === 'results')) startRace();
    if ((e.key === 'p' || e.key === 'P') && phase === 'racing') { phase = 'paused'; showOverlay('paused'); }
    else if ((e.key === 'p' || e.key === 'P') && phase === 'paused') { phase = 'racing'; showOverlay('racing'); }
    if (e.key === 'Escape' && phase === 'paused') { phase = 'racing'; showOverlay('racing'); }
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

  function playerInput() {
    const up = keys['arrowup'] || keys['w'];
    const down = keys['arrowdown'] || keys['s'];
    const left = keys['arrowleft'] || keys['a'];
    const right = keys['arrowright'] || keys['d'];
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
    };
  }

  // ---- Simulation ----------------------------------------------------------
  function leaderProgress() {
    let best = -Infinity;
    for (const c of cars) best = Math.max(best, (c.lap - 1) * track.length + c.progress);
    return best;
  }

  function stepRace(dt) {
    raceTime += dt;
    const lead = leaderProgress();
    for (let i = 0; i < cars.length; i += 1) {
      const car = cars[i];
      if (car.finished) continue;
      let input;
      if (i === 0 && !autoPilot && phase === 'racing') {
        input = playerInput();
      } else {
        input = driveAI(track, drivers[i], lead, rand, dt);
      }
      // Slipstream: a draft when tucked directly behind any rival.
      let draft = false;
      for (let j = 0; j < cars.length; j += 1) {
        if (j !== i && inSlipstream(car, cars[j])) { draft = true; break; }
      }
      const prevLap = car.lap;
      stepCar(track, car, input, dt, raceTime, draft);
      if (i === 0 && car.lap > prevLap && car.lap <= LAPS) {
        audio.lap();
      }
    }
    // Collisions, pairwise.
    for (let i = 0; i < cars.length; i += 1) {
      for (let j = i + 1; j < cars.length; j += 1) {
        if (collideCars(cars[i], cars[j]) && (i === 0 || j === 0)) shake = Math.min(9, shake + 5);
      }
    }
    // Skid marks and smoke trail the player and any drifting rival.
    for (const car of cars) {
      if (car.drifting && car.speed > 10) {
        const bx = car.x - Math.cos(car.heading) * 8;
        const by = car.y - Math.sin(car.heading) * 8;
        const px = -Math.sin(car.heading);
        const py = Math.cos(car.heading);
        for (const side of [-1, 1]) {
          skids.push({
            x1: bx + px * side * 5, y1: by + py * side * 5,
            x2: bx + px * side * 5 - car.vx * dt, y2: by + py * side * 5 - car.vy * dt,
            life: 1,
          });
        }
        if (Math.random() < 0.6) {
          particles.push({ x: bx, y: by, r: 3 + Math.random() * 4, life: 1 });
        }
      }
    }
    if (skids.length > 900) skids.splice(0, skids.length - 900);
    if (particles.length > 200) particles.splice(0, particles.length - 200);
    for (const s of skids) s.life -= dt * 0.12;
    for (const p of particles) { p.life -= dt * 1.4; p.r += dt * 6; }
    skids = skids.filter((s) => s.life > 0);
    particles = particles.filter((p) => p.life > 0);
    shake = Math.max(0, shake - dt * 22);

    const player = cars[0];
    if (player.finished && resultsAt === null) resultsAt = raceTime;
    const allFinished = cars.every((c) => c.finished);
    if (allFinished || (player.finished && raceTime - player.finishTime > 12)) {
      finishRace();
    }
  }

  // ---- HUD + overlays ------------------------------------------------------
  function updateHud() {
    const player = cars[0];
    const rank = raceRank(cars);
    const pos = rank.findIndex((r) => r.i === 0) + 1;
    hud.lap.textContent = `LAP ${Math.min(player.lap, LAPS)}/${LAPS}`;
    hud.pos.textContent = `P${pos}`;
    hud.speed.textContent = `${fmtKmh(player.speed)} km/h`;
    hud.time.textContent = fmtTime(raceTime);
    hud.best.textContent = `BEST ${fmtTime(player.bestLap)}`;
    hud.msg.textContent = player.slipstream ? 'SLIPSTREAM!' : (player.offTrack ? 'OFF TRACK' : '');
    drawMinimap(minimap, track, cars, 0);
  }

  function showOverlay(kind) {
    if (kind === 'title') {
      overlay.innerHTML = `
        <div class="panel">
          <h1>EMBER COAST GP</h1>
          <p class="tag">A top-down circuit racer · 3 laps · 4 cars · no brakes on the straight</p>
          <div class="pick" id="pick-car"></div>
          <div class="pick" id="pick-track"></div>
          <button id="btn-start" class="big">START RACE</button>
          <p class="controls">Drive: ↑ / W accelerate · ↓ / S brake &amp; reverse · ← → / A D steer · P pause · Enter start</p>
        </div>`;
      const carBox = overlay.querySelector('#pick-car');
      CARS.forEach((c, i) => {
        const b = document.createElement('button');
        b.className = `choice${i === carIndex ? ' sel' : ''}`;
        b.style.borderColor = c.color;
        b.innerHTML = `<b style="color:${c.color}">${c.name}</b><span>${c.blurb}</span>`;
        b.onclick = () => { carIndex = i; audio.unlock(); showOverlay('title'); };
        carBox.appendChild(b);
      });
      const trackBox = overlay.querySelector('#pick-track');
      tracks.forEach((t, i) => {
        const b = document.createElement('button');
        b.className = `choice${i === trackIndex ? ' sel' : ''}`;
        b.innerHTML = `<b>${t.name}</b><span>${t.tagline}</span>`;
        b.onclick = () => { trackIndex = i; audio.unlock(); showOverlay('title'); };
        trackBox.appendChild(b);
      });
      overlay.querySelector('#btn-start').onclick = () => startRace();
      overlay.classList.remove('hidden');
    } else if (kind === 'countdown') {
      overlay.innerHTML = `<div class="lights"><span id="light-1"></span><span id="light-2"></span><span id="light-3"></span></div><div class="count" id="count-num">3</div>`;
      overlay.classList.remove('hidden');
    } else if (kind === 'paused') {
      overlay.innerHTML = `<div class="panel"><h1>PAUSED</h1><p class="tag">Press P or Esc to keep racing</p><button id="btn-resume" class="big">RESUME</button></div>`;
      overlay.querySelector('#btn-resume').onclick = () => { phase = 'racing'; showOverlay('racing'); };
      overlay.classList.remove('hidden');
    } else if (kind === 'results') {
      const rank = raceRank(cars);
      const rows = rank.map((r, i) => {
        const c = cars[r.i];
        const time = c.finished ? fmtTime(c.finishTime) : `LAP ${Math.min(c.lap, LAPS)}`;
        return `<tr class="${r.i === 0 ? 'me' : ''}"><td>P${i + 1}</td><td style="color:${c.def.color}">● ${r.i === 0 ? 'YOU · ' : ''}${c.def.name}</td><td>${time}</td><td>${fmtTime(c.bestLap)}</td></tr>`;
      }).join('');
      overlay.innerHTML = `
        <div class="panel">
          <h1>RACE OVER</h1>
          <p class="tag">${track.name} · ${fmtTime(cars[0].finishTime)} · best lap ${fmtTime(cars[0].bestLap)}</p>
          <table><tr><th></th><th>Car</th><th>Time</th><th>Best lap</th></tr>${rows}</table>
          <button id="btn-again" class="big">RACE AGAIN</button>
        </div>`;
      overlay.querySelector('#btn-again').onclick = () => startRace();
      overlay.classList.remove('hidden');
    } else {
      overlay.classList.add('hidden');
      overlay.innerHTML = '';
    }
  }

  // ---- Main loop -----------------------------------------------------------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (phase === 'countdown') {
      countdownT += dt;
      const step = Math.floor(countdownT / 0.5);
      if (step !== countdownStep) {
        countdownStep = step;
        const num = document.getElementById('count-num');
        if (num) num.textContent = step < 3 ? String(3 - step) : 'GO!';
        for (let i = 1; i <= 3; i += 1) {
          const light = document.getElementById(`light-${i}`);
          if (light) light.classList.toggle('on', i <= step);
        }
      }
      if (countdownT >= 1.5) {
        phase = 'racing';
        showOverlay('racing');
      }
    } else if (phase === 'racing') {
      stepRace(dt);
      audio.update(cars[0].speed, cars[0].def.topSpeed, cars[0].drifting, true);
    }
    if (phase === 'title') {
      // Idle camera: the grid at rest, cars waiting for the lights.
      drawWorld(ctx, { track, decor, cars, playerIndex: 0, particles, skids, shake: 0 }, canvas.width, canvas.height);
      drawMinimap(minimap, track, cars, 0);
    } else if (shot === 'overview' && (phase === 'racing' || phase === 'results')) {
      drawOverview(ctx, { track, decor, cars, playerIndex: 0, particles, skids, shake: 0 }, canvas.width, canvas.height);
    } else {
      drawWorld(ctx, { track, decor, cars, playerIndex: 0, particles, skids, shake }, canvas.width, canvas.height);
    }
    if (phase !== 'title') updateHud();
    requestAnimationFrame(frame);
  }

  // ---- Autotest ------------------------------------------------------------
  // Runs the race twice, synchronously, with the same seed, and compares
  // every lap time. Writes the verdict to #test-result as JSON.
  function runAutotest() {
    const verdict = { ok: false, finished: false, errors: [] };
    try {
      const runOnce = () => {
        carIndex = 1; // Falcon GT
        trackIndex = 0; // Ember Coast
        track = tracks[0];
        decor = buildDecor(track, mulberry32(seed + 101));
        spawnCars();
        raceTime = 0;
        phase = 'racing';
        let guard = 0;
        while (!cars.every((c) => c.finished) && guard < 60 * 400) {
          stepRace(DT);
          guard += 1;
        }
        const player = cars[0];
        const rank = raceRank(cars);
        const progress = cars.map((c) => Math.round((c.lap - 1) * track.length + c.progress));
        const finishTimes = cars.map((c) => c.finishTime);
        return {
          laps: player.lapTimes.map((t) => Number(t.toFixed(3))),
          total: Number(player.finishTime.toFixed(3)),
          best: Number((player.bestLap ?? 0).toFixed(3)),
          position: rank.findIndex((r) => r.i === 0) + 1,
          allFinished: cars.every((c) => c.finished),
          progress,
          // The field spread that matters: seconds between the first and
          // last car across the line (progress is rebased at the finish,
          // so a metre spread there would read ~0 for every race).
          fieldSpreadSeconds: Number((Math.max(...finishTimes) - Math.min(...finishTimes)).toFixed(3)),
        };
      };
      const first = runOnce();
      const second = runOnce();
      verdict.ok = first.allFinished && second.allFinished
        && JSON.stringify(first.laps) === JSON.stringify(second.laps)
        && first.total === second.total;
      verdict.finished = first.allFinished;
      verdict.deterministic = JSON.stringify(first.laps) === JSON.stringify(second.laps)
        && first.total === second.total;
      verdict.playerLapTimes = first.laps;
      verdict.playerTotal = first.total;
      verdict.playerBest = first.best;
      verdict.playerPosition = first.position;
      verdict.fieldSpreadSeconds = first.fieldSpreadSeconds;
      verdict.errors = errors;
    } catch (err) {
      verdict.errors = [...errors, String(err && err.message ? err.message : err)];
    }
    testResult.textContent = JSON.stringify(verdict);
    testResult.style.display = 'block';
    // One final frame so the page can be screenshotted after the run.
    drawWorld(ctx, { track, decor, cars, playerIndex: 0, particles, skids, shake: 0 }, canvas.width, canvas.height);
    updateHud();
  }

  // ---- Screenshot poses ----------------------------------------------------
  // ?shot=title | race | overview | results — stages the game for a photo.
  function runShot() {
    if (shot === 'title') {
      track = tracks[0];
      decor = buildDecor(track, mulberry32(seed + 101));
      spawnCars();
      phase = 'title';
      showOverlay('title');
      return;
    }
    carIndex = 1;
    trackIndex = 0;
    track = tracks[0];
    decor = buildDecor(track, mulberry32(seed + 101));
    spawnCars();
    phase = 'racing';
    if (shot === 'race') {
      // Drive to lap 2, mid-straight, four cars in a line.
      let guard = 0;
      while (!(cars[0].lap === 2 && cars[0].progress > track.length * 0.45) && guard < 60 * 200) {
        stepRace(DT);
        guard += 1;
      }
      showOverlay('racing');
    } else if (shot === 'overview') {
      let guard = 0;
      while (raceTime < 6 && guard < 60 * 60) {
        stepRace(DT);
        guard += 1;
      }
      showOverlay('racing');
    } else if (shot === 'results') {
      let guard = 0;
      while (phase !== 'results' && guard < 60 * 400) {
        stepRace(DT);
        guard += 1;
      }
      if (phase !== 'results') finishRace();
    }
    updateHud();
  }

  // ---- Boot ----------------------------------------------------------------
  // A read-only handle for automated play-testing (autotest and CDP drives).
  window.__race = {
    getState() {
      return {
        phase,
        raceTime,
        track: track.name,
        errors: errors.slice(),
        cars: cars.map((c) => ({
          name: c.def.name, x: c.x, y: c.y, heading: c.heading,
          speed: c.speed, lap: c.lap, progress: c.progress,
          lapTimes: c.lapTimes.slice(), finished: c.finished,
        })),
      };
    },
  };

  spawnCars();
  if (autotest) {
    runAutotest();
  } else if (shot) {
    runShot();
  } else {
    phase = 'title';
    showOverlay('title');
  }
  requestAnimationFrame(frame);
}
