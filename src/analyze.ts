import { DIGITAL, DRIFT, FLICKER, STICK, TRIGGER } from "./thresholds.js";
import {
  AxisSnapStats,
  BUTTONS,
  BUTTON_NAMES,
  ButtonStats,
  Cardinal,
  Diagonal,
  DriftStats,
  FlickerStats,
  InputFrame,
  InputStats,
  ReachSample,
  TravelStats,
  TriggerStats,
} from "./types.js";

const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const isNeutral = (v: number) => Math.abs(v) < STICK.NEUTRAL;

// ---------------------------------------------------------------------------
// Empty / merge helpers
// ---------------------------------------------------------------------------

const emptyReach = (): ReachSample => ({ max: 0, samples: 0 });
const emptyDrift = (): DriftStats => ({ runs: 0, frames: 0, positions: {} });
const emptyTrigger = (): TriggerStats => ({ restHist: new Array(101).fill(0), holds: 0, flickers: 0 });

export function emptyStats(): InputStats {
  const buttons = {} as Record<(typeof BUTTON_NAMES)[number], ButtonStats>;
  for (const b of BUTTON_NAMES) buttons[b] = { presses: 0, bounces: 0 };
  return {
    games: 0,
    frames: 0,
    snapX: { releases: 0, snapbacks: 0 },
    snapY: { releases: 0, snapbacks: 0 },
    rawXHist: new Array(256).fill(0),
    mainDrift: emptyDrift(),
    cDrift: emptyDrift(),
    cardinal: { right: emptyReach(), left: emptyReach(), up: emptyReach(), down: emptyReach() },
    diagonal: { upRight: emptyReach(), upLeft: emptyReach(), downRight: emptyReach(), downLeft: emptyReach() },
    triggers: { L: emptyTrigger(), R: emptyTrigger() },
    buttons,
    flicker: { spikes: 0, oscillations: 0 },
    travel: { transitions: 0, instant: 0 },
  };
}

const addHist = (a: number[], b: number[]) => a.forEach((_, i) => (a[i] += b[i]));
const mergeReach = (a: ReachSample, b: ReachSample) => {
  a.max = Math.max(a.max, b.max);
  a.samples += b.samples;
};
const mergeDrift = (a: DriftStats, b: DriftStats) => {
  a.runs += b.runs;
  a.frames += b.frames;
  for (const [k, v] of Object.entries(b.positions)) a.positions[k] = (a.positions[k] ?? 0) + v;
};

/** Merge `b` into `a` (mutates and returns `a`). */
export function mergeStats(a: InputStats, b: InputStats): InputStats {
  a.games += b.games;
  a.frames += b.frames;
  a.snapX.releases += b.snapX.releases;
  a.snapX.snapbacks += b.snapX.snapbacks;
  a.snapY.releases += b.snapY.releases;
  a.snapY.snapbacks += b.snapY.snapbacks;
  addHist(a.rawXHist, b.rawXHist);
  mergeDrift(a.mainDrift, b.mainDrift);
  mergeDrift(a.cDrift, b.cDrift);
  for (const k of Object.keys(a.cardinal) as Cardinal[]) mergeReach(a.cardinal[k], b.cardinal[k]);
  for (const k of Object.keys(a.diagonal) as Diagonal[]) mergeReach(a.diagonal[k], b.diagonal[k]);
  for (const t of ["L", "R"] as const) {
    addHist(a.triggers[t].restHist, b.triggers[t].restHist);
    a.triggers[t].holds += b.triggers[t].holds;
    a.triggers[t].flickers += b.triggers[t].flickers;
  }
  for (const btn of BUTTON_NAMES) {
    a.buttons[btn].presses += b.buttons[btn].presses;
    a.buttons[btn].bounces += b.buttons[btn].bounces;
  }
  a.flicker.spikes += b.flicker.spikes;
  a.flicker.oscillations += b.flicker.oscillations;
  a.travel.transitions += b.travel.transitions;
  a.travel.instant += b.travel.instant;
  return a;
}

// ---------------------------------------------------------------------------
// Detectors (pure functions over series, exported for testing)
// ---------------------------------------------------------------------------

/**
 * Snapback: when a stick is released from a hard hold, the spring can carry it
 * past center so it briefly registers on the opposite side. We look at every
 * release from a hard hold and flag a short (<= MAX_BLIP_FRAMES) opposite-side
 * excursion that then returns, as opposed to a deliberate flick that is held.
 */
export function detectSnapback(v: number[]): AxisSnapStats & { events: number[] } {
  let releases = 0;
  let snapbacks = 0;
  const events: number[] = [];
  let t = 0;
  while (t < v.length - 1) {
    const s = sign(v[t]);
    const leavingHard =
      Math.abs(v[t]) >= STICK.HARD && !(Math.abs(v[t + 1]) >= STICK.HARD && sign(v[t + 1]) === s);
    if (!leavingHard) {
      t++;
      continue;
    }
    const end = Math.min(v.length - 1, t + STICK.RELEASE_WINDOW);
    let released = false;
    let next = t + 1;
    for (let j = t + 1; j <= end; j++) {
      const x = v[j];
      next = j;
      if (Math.abs(x) >= STICK.HARD && sign(x) === s) break; // pressed back in; not a release
      if (isNeutral(x)) {
        released = true;
        continue; // keep looking: the stick may oscillate through the dead zone
      }
      if (sign(x) === -s) {
        released = true;
        let k = j;
        while (k < v.length && sign(v[k]) === -s && !isNeutral(v[k])) k++;
        const len = k - j;
        if (len <= STICK.MAX_BLIP_FRAMES && k < v.length) {
          snapbacks++;
          events.push(j);
          next = k;
        } else {
          // Deliberate flick: resume at the end of the opposite hold so its release is checked too.
          next = k - 1;
        }
        break;
      }
    }
    if (released) releases++;
    t = Math.max(next, t + 1);
  }
  return { releases, snapbacks, events };
}

/**
 * Drift: a stick resting at a low, non-neutral position that does not move for
 * a long time. Players almost never hold an exact light tilt for a full second.
 */
export function detectDrift(xs: number[], ys: number[]): DriftStats {
  const out = emptyDrift();
  let i = 0;
  while (i < xs.length) {
    const x0 = xs[i];
    const y0 = ys[i];
    let j = i + 1;
    while (
      j < xs.length &&
      Math.abs(xs[j] - x0) <= DRIFT.TOLERANCE &&
      Math.abs(ys[j] - y0) <= DRIFT.TOLERANCE
    )
      j++;
    const len = j - i;
    const mag = Math.hypot(x0, y0);
    const nonNeutral = !isNeutral(x0) || !isNeutral(y0);
    if (len >= DRIFT.MIN_RUN_FRAMES && nonNeutral && mag <= DRIFT.MAX_MAGNITUDE) {
      out.runs++;
      out.frames += len;
      const key = `${x0.toFixed(2)},${y0.toFixed(2)}`;
      out.positions[key] = (out.positions[key] ?? 0) + len;
    }
    i = j;
  }
  return out;
}

/** Max reach along each cardinal and diagonal, from processed stick values. */
export function measureReach(xs: number[], ys: number[]) {
  const cardinal: Record<Cardinal, ReachSample> = {
    right: emptyReach(),
    left: emptyReach(),
    up: emptyReach(),
    down: emptyReach(),
  };
  const diagonal: Record<Diagonal, ReachSample> = {
    upRight: emptyReach(),
    upLeft: emptyReach(),
    downRight: emptyReach(),
    downLeft: emptyReach(),
  };
  const bump = (r: ReachSample, v: number) => {
    r.max = Math.max(r.max, v);
    r.samples++;
  };
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const y = ys[i];
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    // Cardinals: one axis dominant and pushed past half-way.
    if (ay < 0.3 && ax >= 0.5) bump(x > 0 ? cardinal.right : cardinal.left, ax);
    if (ax < 0.3 && ay >= 0.5) bump(y > 0 ? cardinal.up : cardinal.down, ay);
    // Diagonals: both axes meaningfully engaged.
    if (ax >= 0.3 && ay >= 0.3 && Math.min(ax, ay) / Math.max(ax, ay) >= 0.5) {
      const key: Diagonal = y > 0 ? (x > 0 ? "upRight" : "upLeft") : x > 0 ? "downRight" : "downLeft";
      bump(diagonal[key], Math.min(1, Math.hypot(x, y)));
    }
  }
  return { cardinal, diagonal };
}

/** Trigger resting floor histogram and digital flicker detection. */
export function analyzeTrigger(analog: number[], digital: boolean[]): TriggerStats {
  const out = emptyTrigger();
  for (let i = 0; i < analog.length; i++) {
    if (!digital[i]) {
      const bin = Math.max(0, Math.min(100, Math.round(analog[i] * 100)));
      out.restHist[bin]++;
    }
    if (digital[i] && (i === 0 || !digital[i - 1])) out.holds++;
  }
  // Flicker: digital drops out briefly while the analog value stays fully pressed.
  for (let i = 0; i < digital.length - 1; i++) {
    if (!(digital[i] && !digital[i + 1])) continue;
    let g = i + 1;
    while (g < digital.length && !digital[g]) g++;
    const gap = g - (i + 1);
    if (g >= digital.length || gap > TRIGGER.MAX_FLICKER_GAP) continue;
    let analogHeld = analog[i] >= TRIGGER.FULL_ANALOG;
    for (let k = i + 1; k < g; k++) analogHeld &&= analog[k] >= TRIGGER.FULL_ANALOG;
    if (analogHeld) out.flickers++;
  }
  return out;
}

/** Button presses and 1-frame-release bounces (switch chatter / double inputs). */
export function analyzeButton(pressed: boolean[], skip: boolean[] = []): ButtonStats {
  let presses = 0;
  let bounces = 0;
  for (let i = 1; i < pressed.length; i++) {
    if (!pressed[i] || pressed[i - 1]) continue;
    presses++;
    // pressed at i-2, released only at i-1, pressed again at i
    if (i >= 2 && pressed[i - 2] && !skip[i] && !skip[i - 1]) bounces++;
  }
  return { presses, bounces };
}

/**
 * Main-stick flicker: the stick reading jumps a long way for only 1-2 frames.
 *
 * Two patterns are counted:
 *  - spike: the stick is steady, hops >= FLICKER.HOP away for 1-2 frames, then
 *    lands back where it was. A thumb can't really do that; a dirty
 *    potentiometer or damaged ribbon cable can.
 *  - oscillation: OSCILLATION_HOPS or more very large hops on consecutive frames.
 *
 * Anything whose whole path stays on the left/right axis is ignored (dash
 * dancing), as are frames spent mashing out of grabs. A 2-frame excursion from
 * neutral is also ignored, as that is a normal quick tap (fastfall, shine, tap jump).
 */
export function detectStickFlicker(
  xs: number[],
  ys: number[],
  skip: boolean[] = [],
): FlickerStats & { events: number[] } {
  const pt = (i: number): [number, number] => [xs[i], ys[i]];
  const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const onDashPath = (pts: [number, number][]) => pts.every((p) => Math.abs(p[1]) <= FLICKER.HORIZONTAL_BAND);
  const out = { spikes: 0, oscillations: 0, events: [] as number[] };
  const n = xs.length;

  let i = FLICKER.STEADY_FRAMES;
  while (i < n) {
    const A = pt(i - 1);
    if (skip[i] || dist(pt(i), A) < FLICKER.HOP) {
      i++;
      continue;
    }

    // Oscillation: several very large hops back-to-back.
    let hops = 1;
    while (i + hops < n && !skip[i + hops] && dist(pt(i + hops), pt(i + hops - 1)) >= FLICKER.HOP) hops++;
    if (hops >= FLICKER.OSCILLATION_HOPS) {
      const pts = Array.from({ length: hops + 1 }, (_, k) => pt(i - 1 + k));
      if (!onDashPath(pts)) {
        out.oscillations++;
        out.events.push(i);
      }
      i += hops;
      continue;
    }

    // Spike: steady beforehand, far away for 1-2 frames, then back.
    let steady = true;
    for (let k = i - FLICKER.STEADY_FRAMES; k < i - 1; k++) steady &&= dist(pt(k), A) <= FLICKER.STEADY_TOLERANCE;
    if (steady) {
      for (let len = 1; len <= FLICKER.MAX_FRAMES && i + len < n; len++) {
        if (dist(pt(i + len - 1), A) < FLICKER.HOP) break;
        if (len === 2 && isNeutral(A[0]) && isNeutral(A[1])) break;
        if (dist(pt(i + len), A) > FLICKER.RETURN_TOLERANCE) continue;
        const pts = Array.from({ length: len + 2 }, (_, k) => pt(i - 1 + k));
        if (!onDashPath(pts) && !skip[i + len]) {
          out.spikes++;
          out.events.push(i);
          i += len;
        }
        break;
      }
    }
    i++;
  }
  return out;
}

/**
 * Center-to-rim travel. Analog sticks usually pass through in-between values;
 * digital (box/rectangle) controllers jump straight to the rim every time.
 */
export function measureTravel(xs: number[], ys: number[]): TravelStats {
  const mag = (i: number) => Math.hypot(xs[i], ys[i]);
  const atCenter = (i: number) => xs[i] === 0 && ys[i] === 0;
  let transitions = 0;
  let instant = 0;
  for (let i = 1; i < xs.length; i++) {
    if (mag(i) < DIGITAL.RIM || mag(i - 1) >= DIGITAL.RIM) continue;
    // walk back through in-between values to see if this move started at center
    let k = i - 1;
    while (k > 0 && i - k < 6 && !atCenter(k) && mag(k) < DIGITAL.RIM) k--;
    if (!atCenter(k)) continue;
    transitions++;
    if (k === i - 1) instant++;
  }
  return { transitions, instant };
}

export function isDigitalController(t: TravelStats): boolean {
  return t.transitions >= DIGITAL.MIN_TRANSITIONS && t.instant / t.transitions >= DIGITAL.INSTANT_RATIO;
}

// ---------------------------------------------------------------------------
// Per-game analysis
// ---------------------------------------------------------------------------

export function analyzeFrames(frames: InputFrame[]): InputStats {
  const s = emptyStats();
  s.games = 1;
  s.frames = frames.length;
  if (frames.length === 0) return s;

  const jx = frames.map((f) => f.jx);
  const jy = frames.map((f) => f.jy);
  const cx = frames.map((f) => f.cx);
  const cy = frames.map((f) => f.cy);

  const sx = detectSnapback(jx);
  const sy = detectSnapback(jy);
  s.snapX = { releases: sx.releases, snapbacks: sx.snapbacks };
  s.snapY = { releases: sy.releases, snapbacks: sy.snapbacks };

  for (const f of frames) {
    if (f.rawX === null) continue;
    s.rawXHist[Math.max(-128, Math.min(127, f.rawX)) + 128]++;
  }

  s.mainDrift = detectDrift(jx, jy);
  s.cDrift = detectDrift(cx, cy);

  const reach = measureReach(jx, jy);
  s.cardinal = reach.cardinal;
  s.diagonal = reach.diagonal;

  const has = (bit: number) => frames.map((f) => (f.buttons & bit) !== 0);
  s.triggers.L = analyzeTrigger(
    frames.map((f) => f.lAnalog),
    has(BUTTONS.L),
  );
  s.triggers.R = analyzeTrigger(
    frames.map((f) => f.rAnalog),
    has(BUTTONS.R),
  );

  const mashing = frames.map((f) => f.mashing);
  for (const b of BUTTON_NAMES) s.buttons[b] = analyzeButton(has(BUTTONS[b]), mashing);

  const fl = detectStickFlicker(jx, jy, mashing);
  s.flicker = { spikes: fl.spikes, oscillations: fl.oscillations };
  s.travel = measureTravel(jx, jy);

  return s;
}
