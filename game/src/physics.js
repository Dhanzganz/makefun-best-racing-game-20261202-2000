// physics.js — arcade car physics and collisions.
//
// A car has a position, a heading and a velocity vector. The engine pushes
// along the heading, steering turns the heading (less at high speed), and
// lateral grip bleeds off sideways velocity — except when the driver throws
// the car into a corner hard, when the rear steps out and the car drifts:
// grip drops, skid marks and smoke appear, and the car keeps most of its
// speed through the slide. Off the asphalt the car drags and loses power.

import { nearestSample, sampleDelta } from './track.js';

export const CARS = [
  {
    id: 'comet', name: 'Comet S', color: '#ff5a3c', accent: '#ffd23c',
    topSpeed: 58, accel: 27, brake: 46, grip: 0.9, turn: 2.65,
    blurb: 'Balanced · 209 km/h',
  },
  {
    id: 'falcon', name: 'Falcon GT', color: '#3ca8ff', accent: '#e8f4ff',
    topSpeed: 66, accel: 24, brake: 44, grip: 0.82, turn: 2.4,
    blurb: 'Fastest · 238 km/h · loose',
  },
  {
    id: 'gecko', name: 'Gecko R', color: '#39d98a', accent: '#0d3b2e',
    topSpeed: 52, accel: 30, brake: 48, grip: 0.96, turn: 2.9,
    blurb: 'Grippy · 187 km/h · planted',
  },
  {
    id: 'vortex', name: 'Vortex X', color: '#ff9f1c', accent: '#3a2b00',
    topSpeed: 62, accel: 25, brake: 45, grip: 0.86, turn: 2.5,
    blurb: 'Wild card · 223 km/h · lively',
  },
];

const CAR_LENGTH = 15;
const CAR_WIDTH = 8;
const CAR_RADIUS = 9;

export function makeCar(def, x, y, heading) {
  return {
    def,
    x, y, heading,
    vx: 0, vy: 0,
    speed: 0,
    drifting: false,
    offTrack: false,
    slipstream: false,
    nearestIndex: 0,
    progress: 0,          // metres travelled along the centreline
    lap: 1,
    gatesHit: 0,          // gates passed in order this lap
    lapStartTime: 0,
    lapTimes: [],
    bestLap: null,
    totalTime: null,
    finished: false,
    finishTime: null,
    // Per-frame scratch for the renderer.
    skid: 0,
    smoke: 0,
  };
}

// How far a car is from the racing line, in metres, and whether it is on it.
export function trackState(track, car) {
  const found = nearestSample(track, car.x, car.y, car.nearestIndex);
  car.nearestIndex = found.index;
  car.offTrack = found.dist > track.halfWidth;
  return found;
}

// One physics step. `input` is { throttle, brake, steer } with steer in
// [-1, 1]; `draft` is true when the car sits in another car's slipstream.
export function stepCar(track, car, input, dt, now, draft) {
  const def = car.def;
  // Nearest sample before this step moves the car, so progress measures the
  // centreline distance actually covered since the previous step.
  const prevIndex = car.nearestIndex;
  const found = trackState(track, car);
  // A car at top speed covers ~1 sample per step; clamp the delta so a
  // spin or a hint-window jump can never teleport it down the track.
  const spacing = track.length / track.samples.length;
  const moved = sampleDelta(track, prevIndex, found.index);
  car.progress += Math.max(-3 * spacing, Math.min(3 * spacing, moved));
  const forwardX = Math.cos(car.heading);
  const forwardY = Math.sin(car.heading);
  const rightX = -forwardY;
  const rightY = forwardX;

  // Speed along the heading and sideways (lateral) speed.
  let forwardSpeed = car.vx * forwardX + car.vy * forwardY;
  let lateralSpeed = car.vx * rightX + car.vy * rightY;

  const onAsphalt = !car.offTrack;
  const surface = onAsphalt ? 1 : 0.55; // grass/sand saps power
  const drag = onAsphalt ? 0.35 : 1.6;  // and drags the car down

  // Engine and brakes.
  if (input.throttle > 0) forwardSpeed += def.accel * surface * input.throttle * dt;
  if (input.brake > 0) {
    if (forwardSpeed > 0.5) forwardSpeed -= def.brake * input.brake * dt;
    else forwardSpeed -= def.accel * 0.55 * input.brake * dt; // reverse
  }
  // Rolling drag and the off-track penalty.
  forwardSpeed -= forwardSpeed * drag * dt;
  if (forwardSpeed < -12) forwardSpeed = -12;

  // Top speed, with a slipstream bonus for a car tucked behind a rival.
  const cap = def.topSpeed * (draft ? 1.06 : 1);
  if (forwardSpeed > cap) forwardSpeed = cap;
  car.slipstream = draft && forwardSpeed > 30;

  // Steering: less lock at high speed, more when the car is planted.
  const steerAuthority = 1 / (1 + Math.max(0, forwardSpeed) * 0.028);
  const steerRate = def.turn * steerAuthority * input.steer;
  car.heading += steerRate * dt * (forwardSpeed >= 0 ? 1 : -1);

  // Drift: hard steering at speed breaks the rear loose. Grip falls, the
  // slide keeps speed, and the renderer paints skid marks and smoke.
  const wantDrift = Math.abs(input.steer) > 0.72 && Math.abs(forwardSpeed) > 26;
  car.drifting = wantDrift;
  const grip = wantDrift ? def.grip * 0.28 : def.grip;
  const lateralDamp = Math.exp(-(onAsphalt ? grip * 6.5 : 3.2) * dt);
  lateralSpeed *= lateralDamp;
  car.skid = wantDrift ? 1 : Math.max(0, car.skid - dt * 3);
  car.smoke = wantDrift ? 1 : Math.max(0, car.smoke - dt * 2);

  // Recompose the velocity from the new heading.
  const nx = Math.cos(car.heading);
  const ny = Math.sin(car.heading);
  car.vx = nx * forwardSpeed + (-ny) * lateralSpeed;
  car.vy = ny * forwardSpeed + nx * lateralSpeed;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);

  // Progress along the track was already advanced above, from the movement
  // of the nearest sample between steps.

  // Checkpoint gates, in order. A gate counts once the car is past it —
  // not only while it sits within a window around it — because the
  // nearest-sample index can jump over a gate when the car cuts across
  // the infield or snaps between two nearby sections. If it jumped past
  // several, they all count (the loop), so a legitimate lap can never
  // deadlock on a gate it already drove through. Crossing the start line
  // with every gate hit completes a lap; crossing it early just restarts
  // the gate hunt.
  const gateCount = track.gates.length;
  const gateSpan = track.samples.length / gateCount;
  while (car.gatesHit < gateCount) {
    const nextGate = track.gates[car.gatesHit];
    let rel = found.index - nextGate;
    if (rel < -track.samples.length / 2) rel += track.samples.length;
    if (rel > track.samples.length / 2) rel -= track.samples.length;
    if (rel < 0) break;
    // Past this gate (rel < gateSpan: before the next gate; rel >=
    // gateSpan: jumped past the next gate too — the loop counts those).
    car.gatesHit += 1;
  }
  if (car.progress >= track.length) {
    if (car.gatesHit >= gateCount) {
      const lapTime = now - car.lapStartTime;
      car.lapTimes.push(lapTime);
      if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapStartTime = now;
      car.progress -= track.length;
      car.lap += 1;
      if (car.lap > 3) {
        car.finished = true;
        car.finishTime = now;
      }
    } else {
      // Cut the course: the lap does not count; the car starts the lap again.
      car.progress = track.length * 0.02;
    }
    car.gatesHit = 0;
  }
}

// Push two overlapping cars apart and trade a little speed. Returns true
// when the pair actually touched (the caller shakes the camera for it).
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const min = CAR_RADIUS * 2;
  if (dist >= min || dist === 0) return false;
  const push = (min - dist) / 2;
  const ux = dx / dist;
  const uy = dy / dist;
  a.x -= ux * push;
  a.y -= uy * push;
  b.x += ux * push;
  b.y += uy * push;
  const relVx = b.vx - a.vx;
  const relVy = b.vy - a.vy;
  const closing = relVx * ux + relVy * uy;
  if (closing < 0) {
    const impulse = -closing * 0.45;
    a.vx -= ux * impulse;
    a.vy -= uy * impulse;
    b.vx += ux * impulse;
    b.vy += uy * impulse;
  }
  return true;
}

// Is `car` tucked in `other`'s slipstream? Directly behind, close, fast.
export function inSlipstream(car, other) {
  const dx = car.x - other.x;
  const dy = car.y - other.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 130 || dist < 8) return false;
  const behind = (dx * Math.cos(other.heading) + dy * Math.sin(other.heading)) < -dist * 0.6;
  return behind;
}

export { CAR_LENGTH, CAR_WIDTH, CAR_RADIUS };
