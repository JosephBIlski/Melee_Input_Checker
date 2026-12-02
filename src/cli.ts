#!/usr/bin/env node
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { analyzeFrames, detectStickFlicker, emptyStats, isDigitalController, mergeStats } from "./analyze.js";
import { evaluate, overallSeverity } from "./evaluate.js";
import { extractGame, findSlpFiles, normalizeCode } from "./extract.js";
import { formatReport } from "./report.js";

const HELP = `Usage: melee-input-checker <replay-dir> --code <CONNECT#CODE> [options]

Reads every .slp replay in <replay-dir>, picks out the games played by the
given Slippi connect code, and analyzes that player's recorded inputs for
signs of controller hardware problems.

Options:
  -c, --code <code>     Slippi connect code to analyze, e.g. ABCD#123 (required)
  -n, --limit <n>       Only analyze the newest <n> matching files (by filename)
      --no-recursive    Do not descend into sub-folders
      --json            Print machine-readable JSON instead of a text report
  -v, --verbose         Show explanations for every check, not just flagged ones
  -h, --help            Show this help

Run with no arguments (or double-click the downloaded program) to be asked
for the folder and connect code instead.
`;

interface RunOptions {
  dir: string;
  code: string;
  limit?: number;
  recursive: boolean;
  json: boolean;
  verbose: boolean;
}

/** An error with a message for the user and the exit code to use. */
class UserError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
  }
}

function parseLimit(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const limit = Number.parseInt(raw, 10);
  if (!Number.isFinite(limit) || limit <= 0) throw new UserError("--limit must be a positive integer");
  return limit;
}

/** Strip the quotes terminals add when a folder is dragged into the window. */
const cleanPath = (p: string) => {
  const unquoted = p.trim().replace(/^(["'])(.*)\1$/, "$2");
  // macOS/Linux terminals escape spaces ("My\ Replays"); Windows paths use backslashes as separators.
  return process.platform === "win32" ? unquoted : unquoted.replace(/\\ /g, " ");
};

/** Likely default Slippi replay folders, most common first. */
function defaultReplayDir(): string | undefined {
  const home = homedir();
  const candidates = [
    join(home, "Documents", "Slippi"),
    join(home, "OneDrive", "Documents", "Slippi"),
    join(home, "Slippi"),
  ];
  return candidates.find((d) => existsSync(d) && statSync(d).isDirectory());
}

/** Double-click / no-argument mode: ask for the folder and code, then wait before closing. */
async function interactive(): Promise<number> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const finish = async (code: number) => {
    await rl.question("\nPress Enter to close.");
    rl.close();
    return code;
  };
  process.stdout.write("Melee Input Checker\nChecks your Slippi replays for signs of controller problems.\n\n");

  const fallback = defaultReplayDir();
  let dir = "";
  for (;;) {
    const hint = fallback ? ` [${fallback}]` : "";
    const answer = cleanPath(
      await rl.question(`Replay folder (you can drag the folder into this window)${hint}: `),
    );
    dir = resolve(answer || fallback || "");
    if ((answer || fallback) && existsSync(dir) && statSync(dir).isDirectory()) break;
    process.stdout.write(answer ? `  Can't find a folder at ${dir}\n` : "  Please enter a folder.\n");
  }

  let code = "";
  for (;;) {
    code = normalizeCode(await rl.question("Your connect code (e.g. ABCD#123): "));
    if (/^[A-Z0-9]{1,8}#\d{1,4}$/.test(code)) break;
    process.stdout.write("  That doesn't look like a connect code. It should look like ABCD#123.\n");
  }
  process.stdout.write("\n");

  try {
    return await finish(run({ dir, code, recursive: true, json: false, verbose: false }));
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    process.stdout.write(`${err.message}\n`);
    return finish(err.exitCode);
  }
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      code: { type: "string", short: "c" },
      limit: { type: "string", short: "n" },
      "no-recursive": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      verbose: { type: "boolean", short: "v", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (positionals.length === 0 && !values.code) {
    if (process.stdin.isTTY && process.stdout.isTTY) return interactive();
    process.stdout.write(HELP);
    return 1;
  }
  if (positionals.length === 0) throw new UserError("Please give the replay folder, e.g. ~/Documents/Slippi");
  if (!values.code) throw new UserError("--code is required (e.g. --code ABCD#123)");
  return run({
    dir: positionals[0],
    code: values.code,
    limit: parseLimit(values.limit),
    recursive: !values["no-recursive"],
    json: values.json,
    verbose: values.verbose,
  });
}

function run(opts: RunOptions): number {
  const dir = resolve(opts.dir);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new UserError(`${dir} is not a folder`);
  const code = normalizeCode(opts.code);
  const { limit } = opts;
  const values = { json: opts.json, verbose: opts.verbose };

  let files = findSlpFiles(dir, opts.recursive);
  if (files.length === 0) throw new UserError(`No .slp replay files found in ${dir}`);
  // Slippi names files Game_YYYYMMDDTHHMMSS.slp, so newest are last when sorted.
  if (limit) files = files.reverse();

  const total = emptyStats();
  const perGame: Array<Record<string, unknown>> = [];
  const controllerFixes: Record<string, number> = {};
  let notFound = 0;
  let errors = 0;
  let scanned = 0;
  const dates: string[] = [];
  const progress = process.stderr.isTTY && !values.json;

  for (const file of files) {
    if (limit && perGame.length >= limit) break;
    scanned++;
    if (progress) process.stderr.write(`\rScanning ${scanned}/${files.length}…`);
    const res = extractGame(file, code);
    if (!res.ok) {
      if (res.reason === "player-not-found") notFound++;
      else errors++;
      continue;
    }
    const g = res.game;
    const stats = analyzeFrames(g.frames);
    mergeStats(total, stats);
    if (g.controllerFix) controllerFixes[g.controllerFix] = (controllerFixes[g.controllerFix] ?? 0) + 1;
    if (g.startAt) dates.push(g.startAt);
    const flicker = detectStickFlicker(
      g.frames.map((f) => f.jx),
      g.frames.map((f) => f.jy),
      g.frames.map((f) => f.mashing),
    );
    perGame.push({
      file: g.file,
      startAt: g.startAt,
      frames: stats.frames,
      snapbackX: ratio(stats.snapX.snapbacks, stats.snapX.releases),
      snapbackY: ratio(stats.snapY.snapbacks, stats.snapY.releases),
      mainDriftFrames: stats.mainDrift.frames,
      cDriftFrames: stats.cDrift.frames,
      triggerFlickersL: stats.triggers.L.flickers,
      triggerFlickersR: stats.triggers.R.flickers,
      stickFlickerFrames: flicker.events.slice(0, 20).map((i) => g.frames[i].frame),
      instantTravelRatio: ratio(stats.travel.instant, stats.travel.transitions),
    });
  }
  if (progress) process.stderr.write("\r\x1b[K");

  if (total.games === 0)
    throw new UserError(
      `No games found for ${code} in ${scanned} replay(s). Check the connect code ` +
        `(replays before Slippi 3.9 may not record it unless metadata includes it).`,
      2,
    );

  const findings = evaluate(total);
  const instantRatio = ratio(total.travel.instant, total.travel.transitions);
  const controllerType = isDigitalController(total.travel)
    ? `digital / box controller (${pct(instantRatio)} of center-to-rim moves are instant)`
    : `analog stick${instantRatio === null ? "" : ` (${pct(instantRatio)} of center-to-rim moves are instant)`}`;
  const overall = overallSeverity(findings);
  dates.sort();
  const dateRange: [string, string] | null = dates.length ? [dates[0].slice(0, 10), dates[dates.length - 1].slice(0, 10)] : null;

  if (values.json) {
    process.stdout.write(
      JSON.stringify(
        {
          code,
          directory: dir,
          filesScanned: scanned,
          gamesAnalyzed: total.games,
          framesAnalyzed: total.frames,
          skippedPlayerNotFound: notFound,
          errors,
          controllerFixes,
          controllerType,
          dateRange,
          overall,
          findings,
          games: perGame.sort((a, b) => String(a.startAt).localeCompare(String(b.startAt))),
        },
        null,
        2,
      ) + "\n",
    );
  } else {
    process.stdout.write(
      formatReport(
        {
          code,
          dir,
          filesScanned: scanned,
          gamesAnalyzed: total.games,
          framesAnalyzed: total.frames,
          skippedNotFound: notFound,
          errors,
          controllerFixes,
          controllerType,
          dateRange,
        },
        findings,
        overall,
        values.verbose,
      ) + "\n",
    );
  }
  return overall === "problem" ? 3 : 0;
}

const ratio = (a: number, b: number) => (b > 0 ? Number((a / b).toFixed(4)) : null);
const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    if (err instanceof UserError) {
      process.stderr.write(`Error: ${err.message}\n`);
      process.exitCode = err.exitCode;
    } else {
      throw err;
    }
  },
);
