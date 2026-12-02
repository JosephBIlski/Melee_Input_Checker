import { isDigitalController } from "./analyze.js";
import { GRADE, STICK, TRIGGER } from "./thresholds.js";
import { BUTTON_NAMES, Cardinal, Diagonal, Finding, InputStats, Severity } from "./types.js";

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;

/** Higher metric = worse. */
function gradeHigh(v: number, g: { watch: number; problem: number }): Severity {
  return v >= g.problem ? "problem" : v >= g.watch ? "watch" : "ok";
}
/** Lower metric = worse. */
function gradeLow(v: number, g: { watch: number; problem: number }): Severity {
  return v < g.problem ? "problem" : v < g.watch ? "watch" : "ok";
}

function histPercentile(hist: number[], p: number): { value: number; total: number } {
  const total = hist.reduce((a, b) => a + b, 0);
  if (total === 0) return { value: 0, total };
  let acc = 0;
  for (let i = 0; i < hist.length; i++) {
    acc += hist[i];
    if (acc >= total * p) return { value: i, total };
  }
  return { value: hist.length - 1, total };
}

function snapbackFinding(axis: "X" | "Y", releases: number, snaps: number): Finding {
  const id = `snapback-${axis.toLowerCase()}`;
  const title = `Main stick snapback (${axis} axis)`;
  if (releases < GRADE.snapbackRate.minSamples)
    return { id, title, severity: "insufficient", summary: `Only ${releases} hard releases observed.` };
  const rate = snaps / releases;
  const dir = axis === "X" ? "unwanted dashbacks / turnarounds" : "unwanted jumps, fastfalls or crouches";
  return {
    id,
    title,
    severity: gradeHigh(rate, GRADE.snapbackRate),
    metric: rate,
    summary: `${snaps} of ${releases} releases from a hard hold bounced to the opposite side (${pct(rate)}).`,
    detail:
      `When the stick is let go it should settle in the dead zone. A brief opposite-side reading can cause ${dir}. ` +
      `High rates usually mean a worn/strong spring or missing snapback capacitors/firmware filtering.`,
  };
}

function rawCenterFinding(s: InputStats): Finding {
  const id = "stick-center";
  const title = "Main stick resting center (raw X)";
  // Look only at values near center so held directions don't dominate the mode.
  let best = 0;
  let bestCount = -1;
  let near = 0;
  for (let raw = -40; raw <= 40; raw++) {
    const c = s.rawXHist[raw + 128];
    near += c;
    if (c > bestCount) {
      bestCount = c;
      best = raw;
    }
  }
  if (near < GRADE.rawCenterOffset.minSamples)
    return {
      id,
      title,
      severity: "insufficient",
      summary:
        near === 0
          ? "No raw stick data in these replays (recorded before Slippi 1.2?)."
          : `Only ${near} frames of near-center raw stick data.`,
    };
  const off = Math.abs(best);
  return {
    id,
    title,
    severity: gradeHigh(off, GRADE.rawCenterOffset),
    metric: best,
    summary: `Most common near-center raw X value is ${best > 0 ? "+" : ""}${best} (dead zone edge is ±${STICK.RAW_DEADZONE + 1}).`,
    detail:
      "A healthy stick rests within a few units of 0. A large offset eats into the dead zone, so small bumps " +
      "register as tilts (drift). Re-plugging the controller recalibrates center; if it persists the pot or stick box may be worn.",
  };
}

function driftFinding(
  which: "main" | "c",
  d: InputStats["mainDrift"],
  frames: number,
  grade: { watch: number; problem: number; minSamples: number },
): Finding {
  const id = which === "main" ? "drift-main" : "drift-c";
  const title = which === "main" ? "Main stick drift" : "C-stick drift";
  if (frames < grade.minSamples)
    return { id, title, severity: "insufficient", summary: `Only ${frames} frames analyzed.` };
  const frac = d.frames / frames;
  const top = Object.entries(d.positions).sort((a, b) => b[1] - a[1])[0];
  return {
    id,
    title,
    severity: gradeHigh(frac, grade),
    metric: frac,
    summary:
      d.runs === 0
        ? "No sustained low-tilt resting positions found."
        : `${d.runs} periods (${pct(frac, 2)} of frames) where the stick sat motionless at a light tilt` +
          (top ? `; most common position (${top[0]}).` : "."),
    detail:
      "Players rarely hold an exact light tilt for a full second. Repeated motionless light-tilt readings " +
      "suggest the stick is not returning to center (drift).",
  };
}

const CARD_LABEL: Record<Cardinal, string> = { right: "Right", left: "Left", up: "Up", down: "Down" };
const DIAG_LABEL: Record<Diagonal, string> = {
  upRight: "Up-right",
  upLeft: "Up-left",
  downRight: "Down-right",
  downLeft: "Down-left",
};

function reachFindings(s: InputStats): Finding[] {
  const out: Finding[] = [];
  const cardSev: string[] = [];
  let worstCard: Severity = "ok";
  let anyCard = false;
  for (const k of Object.keys(s.cardinal) as Cardinal[]) {
    const r = s.cardinal[k];
    if (r.samples < GRADE.cardinalReach.minSamples) {
      cardSev.push(`${CARD_LABEL[k]}: n/a`);
      continue;
    }
    anyCard = true;
    const sev = gradeLow(r.max, GRADE.cardinalReach);
    worstCard = worse(worstCard, sev);
    cardSev.push(`${CARD_LABEL[k]}: ${r.max.toFixed(3)}${sev === "ok" ? "" : ` (${sev})`}`);
  }
  out.push({
    id: "reach-cardinal",
    title: "Main stick cardinal reach",
    severity: anyCard ? worstCard : "insufficient",
    summary: cardSev.join(", "),
    detail:
      "Maximum processed value reached in each direction (1.000 = full). Falling short can make dashes, " +
      "smash attacks or fastfalls fail. Causes: worn/obstructed gate, bad calibration, or a failing pot.",
  });

  const diagSev: string[] = [];
  let worstDiag: Severity = "ok";
  let anyDiag = false;
  for (const k of Object.keys(s.diagonal) as Diagonal[]) {
    const r = s.diagonal[k];
    if (r.samples < GRADE.diagonalReach.minSamples) {
      diagSev.push(`${DIAG_LABEL[k]}: n/a`);
      continue;
    }
    anyDiag = true;
    const sev = gradeLow(r.max, GRADE.diagonalReach);
    worstDiag = worse(worstDiag, sev);
    diagSev.push(`${DIAG_LABEL[k]}: ${r.max.toFixed(3)}${sev === "ok" ? "" : ` (${sev})`}`);
  }
  out.push({
    id: "reach-diagonal",
    title: "Main stick diagonal reach",
    severity: anyDiag ? worstDiag : "insufficient",
    summary: diagSev.join(", "),
    detail:
      "Maximum stick magnitude reached in each diagonal quadrant. Short diagonals affect wavedash angles, " +
      "up-B angles and shield drops. Often a worn or shaved gate notch.",
  });

  // Raw X: per side, only judged if the player actually pushed that way.
  const side = (dir: 1 | -1) => {
    let samples = 0;
    let max = 0;
    for (let raw = 40; raw <= 127; raw++) {
      const c = s.rawXHist[dir * raw + 128] ?? 0;
      samples += c;
      if (c > 0) max = raw;
    }
    return { samples, max };
  };
  const rawParts: string[] = [];
  let worstRaw: Severity = "ok";
  let anyRaw = false;
  let minMax = Infinity;
  for (const [label, r] of [
    ["Left", side(-1)],
    ["Right", side(1)],
  ] as const) {
    if (r.samples < GRADE.rawReach.minSamples) {
      rawParts.push(`${label}: n/a`);
      continue;
    }
    anyRaw = true;
    const sev = gradeLow(r.max, GRADE.rawReach);
    worstRaw = worse(worstRaw, sev);
    minMax = Math.min(minMax, r.max);
    rawParts.push(`${label}: ${r.max}${sev === "ok" ? "" : ` (${sev})`}`);
  }
  out.push({
    id: "reach-raw-x",
    title: "Main stick raw X range",
    severity: anyRaw ? worstRaw : "insufficient",
    metric: anyRaw ? minMax : undefined,
    summary: `Max raw X per side: ${rawParts.join(", ")} (Melee needs ${STICK.RAW_FULL} for a full press).`,
    detail: "If one side never reaches the full value the controller may be miscalibrated or the stick box worn.",
  });
  return out;
}

function triggerFindings(s: InputStats): Finding[] {
  const out: Finding[] = [];
  for (const t of ["L", "R"] as const) {
    const st = s.triggers[t];
    const { value, total } = histPercentile(st.restHist, TRIGGER.FLOOR_PERCENTILE);
    const floor = value / 100;
    if (total < GRADE.triggerFloor.minSamples) {
      out.push({ id: `trigger-${t}-rest`, title: `${t} trigger resting value`, severity: "insufficient", summary: "Not enough data." });
    } else {
      out.push({
        id: `trigger-${t}-rest`,
        title: `${t} trigger resting value`,
        severity: gradeHigh(floor, GRADE.triggerFloor),
        metric: floor,
        summary: `Analog ${t} rests at about ${floor.toFixed(2)} when not pressed (light shield starts near ${TRIGGER.LIGHT_SHIELD}).`,
        detail:
          "A trigger that does not return to 0 can cause accidental light shields or air dodges. " +
          "Check for a weak trigger spring, debris, or a bad trigger slider/pot.",
      });
    }
    const id = `trigger-${t}-flicker`;
    const title = `${t} trigger digital click dropouts`;
    if (st.holds < GRADE.triggerFlickerRate.minSamples) {
      out.push({ id, title, severity: "insufficient", summary: `Only ${st.holds} digital ${t} presses observed.` });
    } else {
      const rate = st.flickers / st.holds;
      out.push({
        id,
        title,
        severity: gradeHigh(rate, GRADE.triggerFlickerRate),
        metric: rate,
        summary: `${st.flickers} of ${st.holds} digital ${t} presses briefly dropped out while fully held (${pct(rate)}).`,
        detail:
          "The digital click should stay on while the trigger is bottomed out. Dropouts point to a worn " +
          "or dirty digital trigger switch, which can eat wavedashes, tech inputs and shields.",
      });
    }
  }
  return out;
}

function buttonFindings(s: InputStats): Finding[] {
  const parts: string[] = [];
  let worst: Severity = "ok";
  let any = false;
  const g = GRADE.buttonBounceRate;
  for (const b of BUTTON_NAMES) {
    const { presses, bounces } = s.buttons[b];
    if (presses < g.minSamples) continue;
    any = true;
    const rate = bounces / presses;
    const sev = bounces >= g.minEvents ? gradeHigh(rate, g) : "ok";
    worst = worse(worst, sev);
    if (sev !== "ok") parts.push(`${b}: ${bounces}/${presses} (${pct(rate)}, ${sev})`);
  }
  const unused = BUTTON_NAMES.filter((b) => s.buttons[b].presses === 0);
  return [
    {
      id: "button-bounce",
      title: "Button double-inputs (chatter)",
      severity: any ? worst : "insufficient",
      summary:
        parts.length > 0
          ? `Re-presses after a single-frame release: ${parts.join("; ")}.`
          : "No buttons show unusual single-frame release/re-press patterns." +
            (unused.length ? ` Never pressed: ${unused.join(", ")}.` : ""),
      detail:
        "A release lasting exactly one frame between two presses is very hard to do by hand. Frequent cases " +
        "suggest a worn or dirty switch that chatters (registering one press as two). Frames spent mashing " +
        "out of grabs are excluded.",
    },
  ];
}

const ORDER: Severity[] = ["ok", "insufficient", "watch", "problem"];
function worse(a: Severity, b: Severity): Severity {
  return ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a;
}

function flickerFinding(s: InputStats): Finding {
  const id = "stick-flicker";
  const title = "Main stick flicker (1-2 frame jumps)";
  const g = GRADE.stickFlickerPerMinute;
  const { spikes, oscillations } = s.flicker;
  const events = spikes + oscillations;
  const minutes = s.frames / 3600;
  const perMin = minutes > 0 ? events / minutes : 0;
  const summary =
    `${spikes} spike(s) where a steady stick jumped far away for 1-2 frames and snapped back, and ` +
    `${oscillations} burst(s) of back-to-back large jumps (${perMin.toFixed(2)} per minute). ` +
    `Left/right dash-dance movement is excluded.`;
  const detail =
    "A real thumb can't teleport the stick across the gate and back in 1-2 frames from a steady hold. " +
    "Repeated cases point to a dirty or worn potentiometer, a damaged stick ribbon cable, or a loose " +
    "connection. Use --json to get the frame numbers so you can check them in a replay or input viewer.";
  if (s.frames < g.minSamples && events < g.minEvents)
    return { id, title, severity: "insufficient", summary: `Only ${minutes.toFixed(1)} minutes analyzed. ${summary}` };
  return {
    id,
    title,
    severity: events >= g.minEvents ? gradeHigh(perMin, g) : "ok",
    metric: perMin,
    summary,
    detail,
  };
}

/** Checks that assume an analog stick and are meaningless on digital (box) controllers. */
const ANALOG_STICK_CHECKS = new Set(["snapback-x", "snapback-y", "stick-center", "drift-main", "stick-flicker"]);

export function evaluate(s: InputStats): Finding[] {
  const findings = [
    snapbackFinding("X", s.snapX.releases, s.snapX.snapbacks),
    snapbackFinding("Y", s.snapY.releases, s.snapY.snapbacks),
    rawCenterFinding(s),
    driftFinding("main", s.mainDrift, s.frames, GRADE.mainDriftFraction),
    flickerFinding(s),
    driftFinding("c", s.cDrift, s.frames, GRADE.cDriftFraction),
    ...reachFindings(s),
    ...triggerFindings(s),
    ...buttonFindings(s),
  ];
  if (!isDigitalController(s.travel)) return findings;
  return findings.map((f) =>
    ANALOG_STICK_CHECKS.has(f.id)
      ? {
          ...f,
          severity: "insufficient" as Severity,
          summary: `Skipped: these replays look like a digital (box) controller. ${f.summary}`,
        }
      : f,
  );
}

export function overallSeverity(findings: Finding[]): Severity {
  return findings.reduce<Severity>((acc, f) => (f.severity === "insufficient" ? acc : worse(acc, f.severity)), "ok");
}
