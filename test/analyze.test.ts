import { describe, expect, it } from "vitest";
import {
  analyzeButton,
  analyzeFrames,
  analyzeTrigger,
  detectDrift,
  detectSnapback,
  detectStickFlicker,
  isDigitalController,
  measureReach,
  measureTravel,
} from "../src/analyze.js";
import { evaluate, overallSeverity } from "../src/evaluate.js";
import { BUTTONS, InputFrame } from "../src/types.js";

const repeat = <T>(v: T, n: number): T[] => new Array(n).fill(v);

describe("detectSnapback", () => {
  it("flags a 1-frame opposite blip after releasing a hard hold", () => {
    const v = [...repeat(1, 10), 0.5, -0.4, 0, ...repeat(0, 10)];
    const r = detectSnapback(v);
    expect(r.releases).toBe(1);
    expect(r.snapbacks).toBe(1);
  });

  it("flags a blip after passing through the dead zone", () => {
    const v = [...repeat(-1, 10), 0, 0.35, 0, ...repeat(0, 10)];
    expect(detectSnapback(v).snapbacks).toBe(1);
  });

  it("does not flag a clean release", () => {
    const v = [...repeat(1, 10), 0.4, 0, ...repeat(0, 10)];
    const r = detectSnapback(v);
    expect(r.releases).toBe(1);
    expect(r.snapbacks).toBe(0);
  });

  it("does not flag a deliberate flick to the other side (dashback)", () => {
    const v = [...repeat(1, 10), 0, ...repeat(-1, 8), ...repeat(0, 5)];
    const r = detectSnapback(v);
    expect(r.snapbacks).toBe(0);
    expect(r.releases).toBe(2);
  });
});

describe("detectDrift", () => {
  it("detects a motionless light tilt held for > 1s", () => {
    const xs = [...repeat(0, 30), ...repeat(0.3, 90), ...repeat(0, 30)];
    const ys = repeat(0, xs.length);
    const d = detectDrift(xs, ys);
    expect(d.runs).toBe(1);
    expect(d.frames).toBe(90);
  });

  it("ignores neutral and full holds", () => {
    const xs = [...repeat(0, 200), ...repeat(1, 200)];
    expect(detectDrift(xs, repeat(0, xs.length)).runs).toBe(0);
  });
});

describe("measureReach", () => {
  it("reports short cardinal reach", () => {
    const xs = [...repeat(0.7, 40), ...repeat(-1, 40)];
    const r = measureReach(xs, repeat(0, xs.length));
    expect(r.cardinal.right.max).toBeCloseTo(0.7);
    expect(r.cardinal.left.max).toBe(1);
  });
});

describe("analyzeTrigger", () => {
  it("counts flicker when digital drops while analog stays full", () => {
    const analog = repeat(1, 10);
    const digital = [true, true, true, false, true, true, true, true, true, true];
    const t = analyzeTrigger(analog, digital);
    expect(t.holds).toBe(2);
    expect(t.flickers).toBe(1);
  });

  it("does not count a real release", () => {
    const analog = [1, 1, 1, 0, 0.2, 1, 1];
    const digital = [true, true, true, false, false, true, true];
    expect(analyzeTrigger(analog, digital).flickers).toBe(0);
  });
});

describe("analyzeButton", () => {
  it("counts a re-press after a single-frame release as a bounce", () => {
    const p = [false, true, true, false, true, true, false, false, false, true];
    const b = analyzeButton(p);
    expect(b.presses).toBe(3);
    expect(b.bounces).toBe(1);
  });

  it("skips bounces while mashing", () => {
    const p = [false, true, false, true];
    expect(analyzeButton(p, [false, false, true, true]).bounces).toBe(0);
  });
});

describe("detectStickFlicker", () => {
  const run = (pts: [number, number][]) =>
    detectStickFlicker(
      pts.map((p) => p[0]),
      pts.map((p) => p[1]),
    );
  const hold = (p: [number, number], n: number) => repeat(p, n);

  it("flags a 1-frame jump away from a steady hold that snaps back", () => {
    const r = run([...hold([0, -1], 10), [0.7, 0.7], ...hold([0, -1], 10)]);
    expect(r.spikes).toBe(1);
    expect(r.events).toEqual([10]);
  });

  it("flags a 2-frame jump from a held position", () => {
    const r = run([...hold([-0.7, -0.7], 10), [0.6, 0.5], [0.6, 0.5], ...hold([-0.7, -0.7], 10)]);
    expect(r.spikes).toBe(1);
  });

  it("flags a 1-frame jump from neutral", () => {
    expect(run([...hold([0, 0], 10), [0.1, 0.95], ...hold([0, 0], 10)]).spikes).toBe(1);
  });

  it("ignores a 2-frame tap from neutral (fastfall / shine)", () => {
    expect(run([...hold([0, 0], 10), [0, -1], [0, -1], ...hold([0, 0], 10)]).spikes).toBe(0);
  });

  it("ignores dash dancing along the left/right axis", () => {
    const pts: [number, number][] = [];
    for (let k = 0; k < 10; k++) pts.push(...hold([1, 0], 3), [-1, 0], [1, 0], ...hold([-1, 0], 3));
    const r = run(pts);
    expect(r.spikes + r.oscillations).toBe(0);
  });

  it("ignores a normal move to a new position", () => {
    expect(run([...hold([0, 0], 10), ...hold([0, 1], 10), ...hold([0.7, -0.7], 10)]).spikes).toBe(0);
  });

  it("flags rapid back-and-forth flicker off the horizontal axis", () => {
    const r = run([...hold([0, 0], 10), [0, 1], [0, -1], [0, 1], [0, -1], ...hold([0, 0], 10)]);
    expect(r.oscillations).toBe(1);
  });

  it("skips frames spent mashing", () => {
    const pts: [number, number][] = [...hold([0, 0], 10), [0, 1], ...hold([0, 0], 10)];
    const skip = pts.map(() => true);
    expect(detectStickFlicker(pts.map((p) => p[0]), pts.map((p) => p[1]), skip).spikes).toBe(0);
  });
});

describe("measureTravel", () => {
  it("recognises a digital controller by instant center-to-rim moves", () => {
    const xs: number[] = [];
    for (let k = 0; k < 150; k++) xs.push(0, 0, 1, 1, 0, 0);
    const t = measureTravel(xs, repeat(0, xs.length));
    expect(t.transitions).toBe(150);
    expect(isDigitalController(t)).toBe(true);
  });

  it("treats gradual travel as analog", () => {
    const xs: number[] = [];
    for (let k = 0; k < 150; k++) xs.push(0, 0.5, 1, 1, 0, 0);
    expect(isDigitalController(measureTravel(xs, repeat(0, xs.length)))).toBe(false);
  });
});

/** Build a synthetic game: lots of right/left dashes, with optional snapback. */
function syntheticGame(snapEvery: number): InputFrame[] {
  const frames: InputFrame[] = [];
  const push = (jx: number, buttons = 0) =>
    frames.push({
      frame: frames.length,
      jx,
      jy: 0,
      cx: 0,
      cy: 0,
      rawX: Math.round(jx * 80),
      lAnalog: 0,
      rAnalog: 0,
      buttons,
      mashing: false,
    });
  for (let i = 0; i < 400; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    push(dir * 0.5); // analog sticks pass through in-between values
    for (let k = 0; k < 8; k++) push(dir, k < 3 ? BUTTONS.A : 0);
    if (snapEvery > 0 && i % snapEvery === 0) push(-dir * 0.4);
    for (let k = 0; k < 6; k++) push(0);
  }
  return frames;
}

describe("end to end", () => {
  it("rates a clean controller OK on snapback", () => {
    const f = evaluate(analyzeFrames(syntheticGame(0)));
    expect(f.find((x) => x.id === "snapback-x")?.severity).toBe("ok");
    expect(f.find((x) => x.id === "drift-main")?.severity).toBe("ok");
  });

  it("skips analog-only checks for a digital controller", () => {
    const frames = syntheticGame(0).filter((f) => Math.abs(f.jx) !== 0.5);
    const f = evaluate(analyzeFrames(frames));
    expect(f.find((x) => x.id === "snapback-x")?.severity).toBe("insufficient");
    expect(f.find((x) => x.id === "stick-flicker")?.severity).toBe("insufficient");
  });

  it("flags heavy snapback as a problem", () => {
    const findings = evaluate(analyzeFrames(syntheticGame(3)));
    expect(findings.find((x) => x.id === "snapback-x")?.severity).toBe("problem");
    expect(overallSeverity(findings)).toBe("problem");
  });
});
