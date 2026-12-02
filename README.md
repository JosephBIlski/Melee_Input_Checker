# Melee Input Checker

Point it at your folder of Slippi replays (`.slp`), give it your connect code, and it reads your recorded inputs to look for signs of controller hardware problems:

| Check | What it looks for | Why it matters |
| --- | --- | --- |
| **Snapback (X / Y)** | After you release the stick from a hard hold, it briefly reads on the *opposite* side for 1–2 frames | Unwanted dashbacks, turnarounds, jumps, fastfalls |
| **Stick flicker** | A steady stick jumps far away (≥ 0.8) for only 1–2 frames and snaps back, or makes 3+ huge jumps in a row. Left/right dash-dance movement, grab mashing, and 2-frame taps from neutral (fastfall, shine) are ignored | Dirty/worn potentiometer or damaged ribbon cable causing phantom inputs |
| **Resting center** | Most common near-center raw X value (should be ≈ 0) | Off-center sticks eat the dead zone → drift |
| **Main / C-stick drift** | The stick sitting motionless at a light tilt for ≥ 1 second, repeatedly | Stick not returning to center |
| **Cardinal & diagonal reach** | Max value reached in each of the 8 directions | Worn gate/notches, bad calibration, failing pot |
| **Raw X range** | Max raw value left and right (Melee needs 80) | Miscalibration or worn stick box |
| **Trigger resting value** | Analog L/R value while not pressed | Accidental light shields / air dodges |
| **Trigger click dropouts** | The digital L/R click dropping for 1–2 frames while the trigger is fully held | Worn digital switch → missed wavedashes, techs, shields |
| **Button chatter** | A press, a release of exactly one frame, then another press | Dirty/worn switch registering one press as two |

The tool also works out whether the stick is analog or a **digital box controller** (one whose stick jumps from center to the rim in a single frame ≥ 95% of the time). For box controllers the analog-only checks (snapback, center, drift, flicker) are skipped.

Each check is graded **OK / WATCH / PROBLEM**, or **N/A** when there isn't enough data (e.g. you never pushed that direction).

> These are heuristics from recorded inputs, not a hardware test. Use them to know what to check with an input viewer or controller tester.

## Download (no install needed)

Grab the file for your computer from the [latest release](https://github.com/JosephBIlski/Melee_Input_Checker/releases/latest). You don't need Node.js or anything else.

| System | File |
| --- | --- |
| Windows | `melee-input-checker-windows-x64.exe` |
| macOS (Apple Silicon) | `melee-input-checker-macos-arm64.zip` |
| Linux | `melee-input-checker-linux-x64.tar.gz` |

**Double-click it.** A window opens and asks for:

1. **Your replay folder.** Press Enter to use the default Slippi folder if it's found, or drag the folder into the window.
2. **Your connect code,** e.g. `ABCD#123`.

The report prints in the window, which stays open until you press Enter.

The programs aren't code-signed, so the first launch shows a warning:

- **Windows:** "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS:** unzip, then double-click. If macOS says it can't verify the developer, open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** next to `melee-input-checker`, and launch it again.
- **Linux:** `tar -xzf melee-input-checker-linux-x64.tar.gz && ./melee-input-checker`

The download is large (about 40–120 MB) because it bundles its own copy of Node.js.

The same file also works from a terminal with the options below, e.g. `melee-input-checker-windows-x64.exe "C:\Users\me\Documents\Slippi" -c ABCD#123`.

## Run from source

Requires Node.js 18+.

```bash
git clone https://github.com/JosephBIlski/Melee_Input_Checker.git
cd Melee_Input_Checker
npm install
npm run build
```

## Usage

```bash
node dist/cli.js "<path to your Slippi folder>" --code ABCD#123
```

Slippi saves replays to `Documents/Slippi` by default, in monthly sub-folders; the tool searches sub-folders automatically.

Options:

| Flag | Description |
| --- | --- |
| `-c, --code <code>` | Connect code to analyze (required). Case-insensitive; `ABCD-123` also works. |
| `-n, --limit <n>` | Only analyze your newest *n* games (useful after swapping controllers). |
| `--no-recursive` | Don't search sub-folders. |
| `--json` | Machine-readable output, including per-game metrics so you can see trends over time, and the frame numbers of any stick flickers (`stickFlickerFrames`) so you can find them in the replay. |
| `-v, --verbose` | Explain every check, not just the flagged ones. |

Exit codes: `0` no problems found, `1` usage error, `2` no games for that code, `3` a PROBLEM was found.

### Example

```
Controller report for LITE#639
  Games:      6 analyzed of 61 .slp files (55 without this player, 0 unreadable)
  Play time:  3.9 minutes (14,064 frames)

[ OK    ] Main stick snapback (X axis)
          0 of 156 releases from a hard hold bounced to the opposite side (0.0%).
[ OK    ] Main stick cardinal reach
          Right: 1.000, Left: 1.000, Up: 1.000, Down: 1.000
[ OK    ] L trigger digital click dropouts
          0 of 154 digital L presses briefly dropped out while fully held (0.0%).
...
Overall: No likely controller problems detected.
```

More games give more reliable results. A few hours of play is a good sample.

## How it works

Replays are parsed with [`@slippi/slippi-js`](https://github.com/project-slippi/slippi-js). The connect code is matched against the game-start settings (Slippi 3.9+) or the replay metadata. For each matching game, the player's per-frame **pre-frame inputs** are extracted: processed stick and C-stick, raw stick X, physical analog L/R, and physical buttons. Detection runs per game, then the statistics are merged and graded.

- `src/extract.ts`: find replays, match the connect code, extract input frames
- `src/analyze.ts`: detectors (snapback, drift, reach, triggers, buttons) and mergeable stats
- `src/evaluate.ts`: turns stats into graded findings
- `src/thresholds.ts`: all detection constants and severity cut-offs in one place
- `src/cli.ts`, `src/report.ts`: command line and text report

### Caveats

- Stick values in replays are Melee's **processed** values (after the dead zone and any UCF/controller-fix processing). Only the X axis has a raw value recorded, so center offset and raw range are X-only.
- Snapback that a modded controller or firmware filters out won't show up, and that's expected: the tool measures what the game actually saw.
- The flicker check's pattern never appeared in about 66 minutes of sample analog-stick play, so it is tuned to be strict. A single event isn't graded; it needs repeat occurrences.
- Thresholds are first-pass estimates. If you have replays from controllers with known issues, tuning `src/thresholds.ts` against them is the best way to improve accuracy.

## Development

```bash
npm test            # unit tests (vitest)
npm run build       # compile TypeScript to dist/
npm run build:exe   # standalone executable for this OS, written to release/
```

### Publishing downloads

`.github/workflows/release.yml` builds the Windows, macOS and Linux executables on GitHub's own machines. Push a version tag to build them and publish a release:

```bash
git tag v0.2.0
git push origin v0.2.0
```

You can also start it from the **Actions** tab with **Run workflow** to get the files as build artifacts without making a release.
