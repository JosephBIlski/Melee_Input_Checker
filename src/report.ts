import { Finding, Severity } from "./types.js";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const color = (code: number, s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);

const BADGE: Record<Severity, string> = {
  ok: color(32, "[ OK    ]"),
  watch: color(33, "[ WATCH ]"),
  problem: color(31, "[PROBLEM]"),
  insufficient: color(90, "[ N/A   ]"),
};

export interface ReportHeader {
  code: string;
  dir: string;
  filesScanned: number;
  gamesAnalyzed: number;
  framesAnalyzed: number;
  skippedNotFound: number;
  errors: number;
  controllerFixes: Record<string, number>;
  controllerType: string;
  dateRange: [string, string] | null;
}

export function formatReport(h: ReportHeader, findings: Finding[], overall: Severity, verbose: boolean): string {
  const lines: string[] = [];
  const minutes = h.framesAnalyzed / 60 / 60;
  lines.push(color(1, `Controller report for ${h.code}`));
  lines.push(`  Directory:  ${h.dir}`);
  lines.push(
    `  Games:      ${h.gamesAnalyzed} analyzed of ${h.filesScanned} .slp files ` +
      `(${h.skippedNotFound} without this player, ${h.errors} unreadable)`,
  );
  lines.push(`  Play time:  ${minutes.toFixed(1)} minutes (${h.framesAnalyzed.toLocaleString()} frames)`);
  if (h.dateRange) lines.push(`  Dates:      ${h.dateRange[0]} → ${h.dateRange[1]}`);
  const fixes = Object.entries(h.controllerFixes)
    .map(([k, v]) => `${k} ×${v}`)
    .join(", ");
  lines.push(`  Stick type: ${h.controllerType}`);
  if (fixes) lines.push(`  Controller fix (Dolphin/UCF setting): ${fixes}`);
  lines.push("");

  for (const f of findings) {
    lines.push(`${BADGE[f.severity]} ${color(1, f.title)}`);
    lines.push(`          ${f.summary}`);
    if (f.detail && (verbose || f.severity === "watch" || f.severity === "problem"))
      lines.push(color(90, `          ${f.detail}`));
  }
  lines.push("");
  const verdict: Record<Severity, string> = {
    ok: color(32, "No likely controller problems detected."),
    watch: color(33, "Some readings are borderline. Keep an eye on the items marked WATCH."),
    problem: color(31, "Likely controller problems found. See the items marked PROBLEM."),
    insufficient: "Not enough data to judge.",
  };
  lines.push(`Overall: ${verdict[overall]}`);
  lines.push(
    color(
      90,
      "These are heuristics based on recorded inputs, not a hardware test. Confirm suspected issues with an input viewer or a controller tester.",
    ),
  );
  return lines.join("\n");
}
