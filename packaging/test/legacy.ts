// Ältere Pakete als Ausgangsstand für Upgrade-, Self-Update- und systemd-Tests: 1.2.1 und 2.2.4 (letzte Version
// mit Anforderung unter /var/lib/evcc-addons/update). Sie entstehen einmalig aus dem Tag (git worktree) und
// liegen dann in dist/legacy/.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../..");
export const VERSION = (
  JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { version: string }
).version;
export const LEGACY_VERSION = "1.2.1";
/** Letzte Version mit dem alten Anforderungsort (Migration in postinstall.sh) */
export const MIGRATION_VERSION = "2.2.4";
export const LEGACY_DIR = resolve(ROOT, "dist/legacy");
export const legacyDebName = (version: string): string => `evcc-addons_${version}_all.deb`;
export const LEGACY_DEB = legacyDebName(LEGACY_VERSION);
/** Bau des Legacy-Pakets (npm ci, Build, nfpm) beim ersten Lauf */
export const BUILD_TIMEOUT_MS = 900_000;

function run(command: string, args: string[], cwd: string): void {
  try {
    execFileSync(command, args, { cwd, stdio: ["ignore", "ignore", "pipe"] });
  } catch (err) {
    const stderr = (err as { stderr?: Buffer }).stderr?.toString("utf8") ?? "";
    throw new Error(`${command} ${args.join(" ")} fehlgeschlagen:\n${stderr}`, { cause: err });
  }
}

/** Baut das Paket des Tags `version` in einem temporären worktree, falls es noch nicht vorliegt */
export function buildLegacyDeb(version = LEGACY_VERSION): void {
  const deb = legacyDebName(version);
  if (existsSync(join(LEGACY_DIR, deb))) return;
  const worktree = join(mkdtempSync(join(tmpdir(), "evcc-addons-legacy-")), "repo");
  run("git", ["worktree", "add", "--detach", worktree, version], ROOT);
  try {
    run("npm", ["ci", "--no-audit", "--no-fund"], worktree);
    run("npm", ["run", "package"], worktree);
    mkdirSync(LEGACY_DIR, { recursive: true });
    copyFileSync(join(worktree, "dist", deb), join(LEGACY_DIR, deb));
  } finally {
    run("git", ["worktree", "remove", "--force", worktree], ROOT);
  }
}
