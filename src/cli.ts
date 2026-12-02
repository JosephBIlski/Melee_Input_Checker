#!/usr/bin/env node
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { analyzeFrames, detectStickFlicker, emptyStats, isDigitalController, mergeStats } from "./analyze.js";
import { evaluate, overallSeverity } from "./evaluate.js";
import { extractGame, findSlpFiles, normalizeCode } from "./extract.js";
import { formatReport } from "./report.js";

const HELP = `Usage: slippi-controller-doctor <replay-dir> --code <CONNECT#CODE> [options]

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
`;

function main() {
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

  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP);
    process.exit(values.help ? 0 : 1);
  }
  if (!values.code) {
    process.stderr.write("Error: --code is required (e.g. --code ABCD#123)\n");
    process.exit(1);
  }
  const dir = resolve(positionals[0]);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    process.stderr.write(`Error: ${dir} is not a directory\n`);
    process.exit(1);
  }
  const code = normalizeCode(values.code);
  const limit = values.limit ? Number.parseInt(values.limit, 10) : undefined;
  if (limit !== undefined && (!Number.isFinite(limit) || limit <= 0)) {
    process.stderr.write("Error: --limit must be a positive integer\n");
    process.exit(1);
  }

  let files = findSlpFiles(dir, !values["no-recursive"]);
  if (files.length === 0) {
    process.stderr.write(`No .slp files found in ${dir}\n`);
    process.exit(1);
  }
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

  if (total.games === 0) {
    process.stderr.write(
      `No games found for ${code} in ${scanned} replay(s). Check the connect code ` +
        `(replays before Slippi 3.9 may not record it unless metadata includes it).\n`,
    );
    process.exit(2);
  }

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
  process.exit(overall === "problem" ? 3 : 0);
}

const ratio = (a: number, b: number) => (b > 0 ? Number((a / b).toFixed(4)) : null);
const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);

main();
