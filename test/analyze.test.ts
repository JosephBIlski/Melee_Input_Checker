import { describe, expect, it } from "vitest";
import {
  analyzeButton,
  analyzeFrames,
  analyzeTrigger,
  detectDrift,
  detectSnapback,
  measureReach,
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

  it("flags heavy snapback as a problem", () => {
    const findings = evaluate(analyzeFrames(syntheticGame(3)));
    expect(findings.find((x) => x.id === "snapback-x")?.severity).toBe("problem");
    expect(overallSeverity(findings)).toBe("problem");
  });
});
