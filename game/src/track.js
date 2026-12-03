// track.js — closed-circuit tracks built from control points with a
// Catmull-Rom spline. A track is a list of sampled centreline points with
// arc length, tangent and normal per sample, plus 8 checkpoint gates that
// a car must pass in order before a lap counts (no course cutting).
//
// World units are metres. A sample is { x, y, tx, ty, nx, ny, s }
// (position, unit tangent, unit normal, arc length from the start line).

const SAMPLES_PER_SEGMENT = 24;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    2 * p1
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function buildSamples(points) {
  const raw = [];
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let k = 0; k < SAMPLES_PER_SEGMENT; k += 1) {
      const t = k / SAMPLES_PER_SEGMENT;
      raw.push({
        x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
        y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
      });
    }
  }
  // Arc length, tangent and normal per sample.
  let length = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const seg = Math.hypot(dx, dy);
    a.s = length;
    length += seg;
  }
  for (let i = 0; i < raw.length; i += 1) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    a.tx = dx / len;
    a.ty = dy / len;
    a.nx = -a.ty;
    a.ny = a.tx;
  }
  return { samples: raw, length };
}

function gatesFor(samples, count) {
  const gates = [];
  for (let g = 0; g < count; g += 1) {
    gates.push(Math.floor((g / count) * samples.length));
  }
  return gates;
}

export function buildTrack(def) {
  const { samples, length } = buildSamples(def.points);
  return {
    id: def.id,
    name: def.name,
    tagline: def.tagline,
    halfWidth: def.halfWidth,
    samples,
    length,
    gates: gatesFor(samples, 8),
    theme: def.theme,
    // Start line sits at sample 0; the grid forms behind it.
    start: samples[0],
  };
}

// Nearest centreline sample to (x, y). The caller passes its last index as
// a hint so the search stays local; a full scan runs when the hint is stale.
export function nearestSample(track, x, y, hint) {
  const { samples } = track;
  const n = samples.length;
  let best = hint >= 0 && hint < n ? hint : 0;
  let bestD = Infinity;
  const scan = (from, to) => {
    for (let i = from; i < to; i += 1) {
      const s = samples[i];
      const dx = s.x - x;
      const dy = s.y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  };
  if (hint >= 0 && hint < n) {
    // Search a window around the hint, WRAPPING around the loop: a car
    // crossing the start line must still find the samples just past it,
    // or the hint goes stale at the corner and the car circles forever.
    let atEdge = false;
    for (let k = -40; k <= 40; k += 1) {
      const i = (hint + k + n) % n;
      const s = samples[i];
      const dx = s.x - x;
      const dy = s.y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
        atEdge = (k === -40 || k === 40);
      }
    }
    // The hint window can miss the true nearest after a jump or a spin.
    if (atEdge) scan(0, n);
  } else {
    scan(0, n);
  }
  return { index: best, dist: Math.sqrt(bestD), sample: samples[best] };
}

// Progress of a car along the track, in metres from the start line, given
// its nearest sample index and the previous index (wraps handled).
export function sampleDelta(track, prevIndex, nextIndex) {
  const n = track.samples.length;
  let d = nextIndex - prevIndex;
  if (d > n / 2) d -= n;
  if (d < -n / 2) d += n;
  return d * (track.length / n);
}

// ---- The two tracks -------------------------------------------------------

// Ember Coast: sunset cliffs. A fast sweeper, a hairpin, then a long
// straight back along the sea. Control points trace the racing line.
export const EMBER_COAST = {
  id: 'ember',
  name: 'Ember Coast',
  tagline: 'Sunset cliffs · hairpin · sea straight',
  halfWidth: 46,
  theme: 'sunset',
  points: [
    [0, 0], [0, 230], [110, 340], [300, 340],
    [400, 240], [380, 90], [290, -50], [110, -60],
  ],
};

// Neon Docks: night harbour. Tight chicanes, a double-apex bowl and a
// kinked back straight under the cranes.
export const NEON_DOCKS = {
  id: 'neon',
  name: 'Neon Docks',
  tagline: 'Night harbour · chicanes · crane straight',
  halfWidth: 42,
  theme: 'night',
  points: [
    [0, 0], [20, 200], [130, 300], [230, 255], [310, 300],
    [390, 190], [350, 70], [390, -50], [270, -130], [110, -110], [-90, -60],
  ],
};

export function buildAllTracks() {
  return [buildTrack(EMBER_COAST), buildTrack(NEON_DOCKS)];
}
