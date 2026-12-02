// Builds a standalone executable (no Node/npm needed to run it) for the
// platform this script runs on, using Node's single executable application
// support: https://nodejs.org/api/single-executable-applications.html
//
// Usage: npm run build:exe   ->  release/melee-input-checker-<os>-<arch>[.exe|.zip|.tar.gz]
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { inject } from "postject";

const NAME = "melee-input-checker";
const OS = { win32: "windows", darwin: "macos", linux: "linux" }[process.platform] ?? process.platform;
const BUILD = "build";
const RELEASE = "release";

rmSync(BUILD, { recursive: true, force: true });
mkdirSync(BUILD, { recursive: true });
mkdirSync(RELEASE, { recursive: true });

// 1. Bundle the CLI and all dependencies into a single CommonJS file.
const bundle = join(BUILD, `${NAME}.cjs`);
await build({
  entryPoints: ["src/cli.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  outfile: bundle,
  logLevel: "warning",
});

// 2. Turn the bundle into a SEA blob.
const blob = join(BUILD, "sea-prep.blob");
const config = join(BUILD, "sea-config.json");
writeFileSync(
  config,
  JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false }),
);
execFileSync(process.execPath, ["--experimental-sea-config", config], { stdio: "inherit" });

// 3. Copy this Node binary and inject the blob into it.
const exeName = `${NAME}${process.platform === "win32" ? ".exe" : ""}`;
const exe = join(BUILD, exeName);
copyFileSync(process.execPath, exe);
chmodSync(exe, 0o755);
if (process.platform === "darwin") execFileSync("codesign", ["--remove-signature", exe], { stdio: "inherit" });
await inject(exe, "NODE_SEA_BLOB", readFileSync(blob), {
  sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  machoSegmentName: process.platform === "darwin" ? "NODE_SEA" : undefined,
});
// macOS refuses to run unsigned arm64 binaries; an ad-hoc signature is enough.
if (process.platform === "darwin") execFileSync("codesign", ["--sign", "-", exe], { stdio: "inherit" });

// 4. Package. Windows gets a bare .exe; macOS/Linux get an archive so the
//    executable permission survives the download.
const base = `${NAME}-${OS}-${process.arch}`;
let out;
if (process.platform === "win32") {
  out = join(RELEASE, `${base}.exe`);
  copyFileSync(exe, out);
} else if (process.platform === "darwin") {
  out = join(RELEASE, `${base}.zip`);
  rmSync(out, { force: true });
  execFileSync("ditto", ["-c", "-k", exe, out], { stdio: "inherit" });
} else {
  out = join(RELEASE, `${base}.tar.gz`);
  execFileSync("tar", ["-czf", out, "-C", BUILD, exeName], { stdio: "inherit" });
}
console.log(`Built ${out}`);
