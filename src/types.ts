/** One frame of a single player's controller state, extracted from a replay. */
export interface InputFrame {
  frame: number;
  /** Processed main stick, [-1, 1]. */
  jx: number;
  jy: number;
  /** Processed C-stick, [-1, 1]. */
  cx: number;
  cy: number;
  /** Raw main-stick X from the controller (int8), or null on old replays. */
  rawX: number | null;
  /** Physical analog trigger values, [0, 1]. */
  lAnalog: number;
  rAnalog: number;
  /** Physical button bitfield (see BUTTONS). */
  buttons: number;
  /** True while the player is grabbed and likely mashing (bounce detection is skipped). */
  mashing: boolean;
}

/** GameCube physical button bits as stored in Slippi's pre-frame `physicalButtons`. */
export const BUTTONS = {
  Z: 0x0010,
  R: 0x0020,
  L: 0x0040,
  A: 0x0100,
  B: 0x0200,
  X: 0x0400,
  Y: 0x0800,
} as const;
export type ButtonName = keyof typeof BUTTONS;
export const BUTTON_NAMES = Object.keys(BUTTONS) as ButtonName[];

export interface AxisSnapStats {
  releases: number;
  snapbacks: number;
}

export interface ReachSample {
  max: number;
  samples: number;
}

export type Cardinal = "right" | "left" | "up" | "down";
export type Diagonal = "upRight" | "upLeft" | "downRight" | "downLeft";

export interface DriftStats {
  runs: number;
  frames: number;
  /** Frames per position, keyed "x,y" (rounded), to show the most common drift vector. */
  positions: Record<string, number>;
}

export interface TriggerStats {
  /** Histogram of analog values (0..100, 0.01 per bin) while the digital button is NOT pressed. */
  restHist: number[];
  /** Number of distinct digital presses. */
  holds: number;
  /** Digital drop-outs of <= MAX_FLICKER_GAP frames while the analog value stayed full. */
  flickers: number;
}

export interface ButtonStats {
  presses: number;
  /** Presses that followed a release lasting exactly one frame. */
  bounces: number;
}

/** Mergeable statistics for one or many games. */
export interface InputStats {
  games: number;
  frames: number;
  snapX: AxisSnapStats;
  snapY: AxisSnapStats;
  /** Histogram of raw X values, index = raw + 128. */
  rawXHist: number[];
  mainDrift: DriftStats;
  cDrift: DriftStats;
  cardinal: Record<Cardinal, ReachSample>;
  diagonal: Record<Diagonal, ReachSample>;
  triggers: { L: TriggerStats; R: TriggerStats };
  buttons: Record<ButtonName, ButtonStats>;
  /** Main-stick 1-2 frame spikes / rapid oscillation (possible pot or ribbon fault). */
  flicker: FlickerStats;
  /** How the stick travels from center to the rim (used to recognise digital/box controllers). */
  travel: TravelStats;
}

export interface FlickerStats {
  /** Steady stick jumps far away for 1-2 frames, then snaps back to where it was. */
  spikes: number;
  /** Three or more consecutive very large hops in a row. */
  oscillations: number;
}

export interface TravelStats {
  /** Center-to-rim movements. */
  transitions: number;
  /** ...of which completed in a single frame with no in-between value. */
  instant: number;
}

export type Severity = "ok" | "watch" | "problem" | "insufficient";

export interface Finding {
  id: string;
  title: string;
  severity: Severity;
  summary: string;
  detail?: string;
  metric?: number;
}
