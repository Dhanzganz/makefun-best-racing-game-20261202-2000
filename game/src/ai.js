// ai.js — the rival drivers and the autotest autopilot.
//
// Every driver reads the same racing line: a lookahead point on the
// centreline, a target speed from the curvature ahead, and a rubber band
// that keeps the field close. The only difference between a rival and the
// autotest's player is skill: rivals get a fixed skill per car, the
// autopilot drives at the player's own car at full skill.

import { nearestSample } from './track.js';

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// Curvature ahead of the car, as the sharpest turn angle over the next
// `look` samples. A straight returns ~0; a hairpin returns a large angle.
function curvatureAhead(track, index, look) {
  const n = track.samples.length;
  const a = track.samples[index];
  const b = track.samples[(index + look) % n];
  const c = track.samples[(index + look * 2) % n];
  const ang1 = Math.atan2(b.y - a.y, b.x - a.x);
  const ang2 = Math.atan2(c.y - b.y, c.x - b.x);
  return Math.abs(wrapAngle(ang2 - ang1));
}

export function makeDriver(car, skill) {
  return {
    car, skill, steerSmooth: 0,
    // Anti-jam: a car pinned in a pile (full throttle, no speed) reverses
    // briefly with a random steer so the jam breaks instead of deadlocking.
    stuckTimer: 0, unstickTimer: 0, unstickSteer: 0,
  };
}

// One AI decision. `leaderProgress` is the progress of the car ahead of
// the field (used for the rubber band); `rand` is the race's seeded RNG
// for the driver's small wobble.
export function driveAI(track, driver, leaderProgress, rand, dt) {
  const car = driver.car;
  const found = nearestSample(track, car.x, car.y, car.nearestIndex);
  const n = track.samples.length;

  // Lookahead grows with speed: fast cars aim further down the road.
  // (Too far and the car cuts the corner's inside; ~95 m at top speed
  // keeps it on the racing line.)
  const speed = Math.max(0, car.speed);
  const look = Math.floor(4 + speed * 0.3);
  const target = track.samples[(found.index + look) % n];
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  const err = wrapAngle(desired - car.heading);

  // Smooth the steering so the car does not saw at the wheel.
  const raw = Math.max(-1, Math.min(1, err * 2.4));
  driver.steerSmooth += (raw - driver.steerSmooth) * Math.min(1, dt * 9);

  // Target speed from the corner ahead: read the radius of the bend from
  // the turn angle over a fixed chord, then cap speed by lateral grip
  // (v = sqrt(a * R)). A hairpin asks for ~20 m/s, a sweeper for ~45,
  // a straight for top speed — and never less than 17, so the car can
  // never crawl itself into a standstill. The rubber band then pulls a
  // trailing car forward and holds a leading one back, so the field
  // stays close for a whole race.
  const scan = 12; // samples per chord (~55 m)
  const corner = curvatureAhead(track, found.index, scan);
  const chordLen = scan * (track.length / track.samples.length);
  const radius = corner > 0.02 ? chordLen / corner : Infinity;
  let targetSpeed = Math.min(car.def.topSpeed, Math.sqrt(11 * radius));
  targetSpeed = Math.max(17, targetSpeed);
  const gap = leaderProgress - car.progress;
  const band = Math.max(0.9, Math.min(1.1, 1 + gap * 0.0012));
  targetSpeed = Math.min(targetSpeed, car.def.topSpeed * driver.skill * band);

  // A tiny seeded wobble keeps the three rivals from driving in lockstep.
  const wobble = (rand() - 0.5) * 0.12;

  const throttle = speed < targetSpeed ? 1 : 0;
  const brake = speed > targetSpeed + 3 ? 1 : 0;

  // Anti-jam: if the car has been trying to go but is barely moving, it is
  // pinned in a pile. Back out of it for a moment, then carry on. The
  // random steer and duration keep four cars from re-piling in lockstep.
  if (driver.unstickTimer > 0) {
    driver.unstickTimer -= dt;
    return { throttle: 0, brake: 1, steer: driver.unstickSteer };
  }
  if (speed < 2 && throttle > 0) {
    driver.stuckTimer += dt;
    if (driver.stuckTimer > 2) {
      driver.stuckTimer = 0;
      driver.unstickTimer = 0.8 + rand() * 0.8;
      driver.unstickSteer = rand() < 0.5 ? -1 : 1;
    }
  } else {
    driver.stuckTimer = 0;
  }

  return {
    throttle,
    brake,
    steer: Math.max(-1, Math.min(1, driver.steerSmooth + wobble)),
  };
}
