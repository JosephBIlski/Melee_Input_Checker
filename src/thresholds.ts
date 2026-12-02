/**
 * Tunable constants for detection and severity grading.
 *
 * Melee stick values in Slippi pre-frame data are *processed* floats in [-1, 1].
 * The game maps raw controller values to `raw / 80`, zeroes anything inside the
 * dead zone (|raw| <= 22, i.e. |value| < 0.2875) and clamps to the unit circle.
 */
export const STICK = {
  /** Anything below this (processed) is inside the dead zone. */
  NEUTRAL: 0.28,
  /** A "hard" hold, e.g. dash / smash-input territory. */
  HARD: 0.8,
  /** Frames after leaving a hard hold in which we look for an opposite-side blip. */
  RELEASE_WINDOW: 4,
  /** An opposite-side excursion this short (frames) that returns is treated as snapback. */
  MAX_BLIP_FRAMES: 2,
  /** Raw X units per full press in Melee. */
  RAW_FULL: 80,
  /** Raw dead zone edge (|raw| <= 22 reads as 0). */
  RAW_DEADZONE: 22,
} as const;

export const DRIFT = {
  /** A static, low-magnitude, non-neutral position held at least this long is suspicious. */
  MIN_RUN_FRAMES: 60,
  /** Upper bound on magnitude for a "drift-like" position. */
  MAX_MAGNITUDE: 0.45,
  /** Values within this of the run's first value count as "the same position". */
  TOLERANCE: 0.026,
} as const;

export const TRIGGER = {
  /** Analog value above which Melee starts treating the trigger as pressed (light shield). */
  LIGHT_SHIELD: 0.3,
  /** Analog value we consider "fully pressed" when checking digital flicker. */
  FULL_ANALOG: 0.7,
  /** Max gap (frames) in the digital press, while analog stays full, counted as flicker. */
  MAX_FLICKER_GAP: 2,
  /** Percentile of resting (digital-not-pressed) analog values used as the "floor". */
  FLOOR_PERCENTILE: 0.1,
} as const;

export const FLICKER = {
  /** A "very large hop" in processed stick distance (rim-to-center is 1.0, notch-to-cardinal ~0.77). */
  HOP: 0.8,
  /** Max frames the stick may sit at the far value before returning. */
  MAX_FRAMES: 2,
  /** Frames the stick must be steady before a spike for it to count. */
  STEADY_FRAMES: 3,
  /** "Steady" = within this distance of the pre-spike position. */
  STEADY_TOLERANCE: 0.05,
  /** The stick must come back to within this distance of where it started. */
  RETURN_TOLERANCE: 0.15,
  /** Points with |y| at or below this are on the left/right (dash-dance) path and are ignored. */
  HORIZONTAL_BAND: 0.3,
  /** Hops in a row (each >= HOP, one frame apart) that count as an oscillation. */
  OSCILLATION_HOPS: 3,
} as const;

export const DIGITAL = {
  /** Magnitude counted as "on the rim". */
  RIM: 0.9,
  /** If at least this share of center-to-rim moves take a single frame, it's a digital (box) controller. */
  INSTANT_RATIO: 0.95,
  MIN_TRANSITIONS: 100,
} as const;

/** Severity cut-offs. `watch` = worth keeping an eye on, `problem` = likely hardware fault. */
export const GRADE = {
  // Sample replays from healthy-looking analog sticks measured 0-8%.
  snapbackRate: { watch: 0.08, problem: 0.15, minSamples: 50 },
  rawCenterOffset: { watch: 7, problem: 14, minSamples: 600 },
  mainDriftFraction: { watch: 0.01, problem: 0.05, minSamples: 3600 },
  cDriftFraction: { watch: 0.005, problem: 0.03, minSamples: 3600 },
  cardinalReach: { watch: 0.95, problem: 0.8, minSamples: 30 },
  diagonalReach: { watch: 0.95, problem: 0.85, minSamples: 30 },
  rawReach: { watch: 80, problem: 64, minSamples: 30 },
  triggerFloor: { watch: 0.15, problem: 0.3, minSamples: 600 },
  triggerFlickerRate: { watch: 0.02, problem: 0.08, minSamples: 30 },
  buttonBounceRate: { watch: 0.03, problem: 0.08, minSamples: 50, minEvents: 3 },
  /** Spikes + oscillations per minute of play. Healthy analog sticks measured ~0. */
  stickFlickerPerMinute: { watch: 0.1, problem: 0.5, minSamples: 5 * 60 * 60, minEvents: 3 },
} as const;
