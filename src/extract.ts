import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SlippiGame, isCommandGrabbed, isGrabbed } from "@slippi/slippi-js/node";
import { InputFrame } from "./types.js";

/** Normalize a connect code for comparison: "abcd#123" / "ABCD-123" -> "ABCD#123". */
export function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/[-＃]/g, "#");
}

/** Recursively (by default) list .slp files under `dir`. */
export function findSlpFiles(dir: string, recursive = true): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (recursive) walk(p);
      } else if (name.toLowerCase().endsWith(".slp")) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

export interface ExtractedGame {
  file: string;
  startAt: string | null;
  playerIndex: number;
  characterId: number | undefined;
  controllerFix: string | undefined;
  frames: InputFrame[];
}

export type ExtractResult =
  | { ok: true; game: ExtractedGame }
  | { ok: false; file: string; reason: "player-not-found" | "no-frames" | "error"; message?: string };

/** Find which port the connect code played on, using settings (3.9+) or metadata. */
function findPlayerIndex(game: SlippiGame, code: string): number | null {
  const settings = game.getSettings();
  for (const p of settings?.players ?? []) {
    if (p.connectCode && normalizeCode(p.connectCode) === code) return p.playerIndex;
  }
  const meta = game.getMetadata();
  for (const [idx, p] of Object.entries(meta?.players ?? {})) {
    const c = p?.names?.code;
    if (c && normalizeCode(c) === code) return Number(idx);
  }
  return null;
}

export function extractGame(file: string, connectCode: string): ExtractResult {
  const code = normalizeCode(connectCode);
  try {
    const game = new SlippiGame(file);
    const playerIndex = findPlayerIndex(game, code);
    if (playerIndex === null) return { ok: false, file, reason: "player-not-found" };

    const settings = game.getSettings();
    const player = settings?.players.find((p) => p.playerIndex === playerIndex);
    const allFrames = game.getFrames();
    const keys = Object.keys(allFrames)
      .map(Number)
      .sort((a, b) => a - b);

    const frames: InputFrame[] = [];
    for (const k of keys) {
      const entry = allFrames[k]?.players?.[playerIndex];
      const pre = entry?.pre;
      if (!pre) continue;
      const state = entry?.post?.actionStateId ?? -1;
      frames.push({
        frame: k,
        jx: pre.joystickX ?? 0,
        jy: pre.joystickY ?? 0,
        cx: pre.cStickX ?? 0,
        cy: pre.cStickY ?? 0,
        rawX: pre.rawJoystickX ?? null,
        lAnalog: pre.physicalLTrigger ?? 0,
        rAnalog: pre.physicalRTrigger ?? 0,
        buttons: pre.physicalButtons ?? 0,
        mashing: state >= 0 && (isGrabbed(state) || isCommandGrabbed(state)),
      });
    }
    if (frames.length === 0) return { ok: false, file, reason: "no-frames" };

    return {
      ok: true,
      game: {
        file,
        startAt: game.getMetadata()?.startAt ?? null,
        playerIndex,
        characterId: player?.characterId,
        controllerFix: player?.controllerFix,
        frames,
      },
    };
  } catch (err) {
    return { ok: false, file, reason: "error", message: err instanceof Error ? err.message : String(err) };
  }
}
