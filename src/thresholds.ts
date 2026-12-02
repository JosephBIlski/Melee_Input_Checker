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

/** Severity cut-offs. `watch` = worth keeping an eye on, `problem` = likely hardware fault. */
export const GRADE = {
  snapbackRate: { watch: 0.04, problem: 0.1, minSamples: 50 },
  rawCenterOffset: { watch: 7, problem: 14, minSamples: 600 },
  mainDriftFraction: { watch: 0.01, problem: 0.05, minSamples: 3600 },
  cDriftFraction: { watch: 0.005, problem: 0.03, minSamples: 3600 },
  cardinalReach: { watch: 0.95, problem: 0.8, minSamples: 30 },
  diagonalReach: { watch: 0.95, problem: 0.85, minSamples: 30 },
  rawReach: { watch: 80, problem: 64, minSamples: 30 },
  triggerFloor: { watch: 0.15, problem: 0.3, minSamples: 600 },
  triggerFlickerRate: { watch: 0.02, problem: 0.08, minSamples: 30 },
  buttonBounceRate: { watch: 0.03, problem: 0.08, minSamples: 50, minEvents: 3 },
} as const;
