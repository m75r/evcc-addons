// Liest und löscht die Anforderung des Proxys (request.json). Das Verzeichnis gehört root (Modus 1730): Der
// Proxy-User darf darin nur Dateien anlegen, es aber nicht ersetzen. Das prüft der Updater vor dem Lesen und
// vor dem Löschen; die Datei selbst öffnet er ohne Symlinks zu folgen und ohne eine FIFO blockierend zu öffnen.
import { constants, type Stats } from "node:fs";
import { lstat, open, realpath, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { parseUpdateRequest, type UpdateRequest } from "../platform/update-status.js";
import { errorMessage } from "../util.js";

export type TakenRequest = { request: UpdateRequest } | { invalid: string } | null;

export interface TakeOptions {
  /** Erwarteter Eigentümer des Verzeichnisses, Standard 0 (root); austauschbar für Tests */
  ownerUid?: number;
}

const MAX_BYTES = 1024;
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const STICKY = 0o1000;
const OTHERS_WRITE = 0o002;

/**
 * null: keine Anforderung. Bei vertrauenswürdigem Verzeichnis wird die Datei in jedem Fall gelöscht (auch
 * Symlink, FIFO, Übergröße, ungültiger Inhalt), damit die Path-Unit nicht erneut auslöst. In einem nicht
 * vertrauenswürdigen Verzeichnis löscht root nichts. Meldungen nennen nie den Inhalt.
 */
export async function takeRequest(path: string, opts: TakeOptions = {}): Promise<TakenRequest> {
  const dir = dirname(path);
  const ownerUid = opts.ownerUid ?? 0;
  const dirState = await checkDir(dir, ownerUid);
  if (dirState === "missing") return null;
  if (dirState !== "ok") return { invalid: dirState };
  const result = await readRequest(path);
  if (result === null) return null;
  await removeRequest(path, dir, ownerUid);
  return result;
}

/** "ok", "missing" oder der Grund, warum das Verzeichnis nicht vertrauenswürdig ist */
async function checkDir(dir: string, ownerUid: number): Promise<string> {
  try {
    const stats = await lstat(dir);
    if (stats.isSymbolicLink() || !stats.isDirectory()) return `${dir} ist kein Verzeichnis`;
    const unsafe = unsafeDirReason(stats, ownerUid);
    if (unsafe) return `${dir} ${unsafe}`;
    if ((await realpath(dir)) !== dir) return `${dir} enthält einen Symlink`;
    return "ok";
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    return `${dir} nicht lesbar: ${errorMessage(err)}`;
  }
}

/** Eigentümer, Sticky-Bit und kein Schreibrecht für andere; null, wenn alles passt */
function unsafeDirReason(stats: Stats, ownerUid: number): string | null {
  if (stats.uid !== ownerUid) return `gehört nicht uid ${ownerUid}`;
  if ((stats.mode & STICKY) === 0) return "hat kein Sticky-Bit";
  if ((stats.mode & OTHERS_WRITE) !== 0) return "ist für alle beschreibbar";
  return null;
}

async function readRequest(path: string): Promise<TakenRequest> {
  let handle;
  try {
    handle = await open(path, OPEN_FLAGS);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    if (code === "ELOOP") return { invalid: `${path} ist ein Symlink` };
    return { invalid: `${path} nicht lesbar (${code ?? errorMessage(err)})` };
  }
  try {
    return await readHandle(handle, path);
  } finally {
    await handle.close();
  }
}

async function readHandle(
  handle: Awaited<ReturnType<typeof open>>,
  path: string,
): Promise<TakenRequest> {
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) return { invalid: `${path} ist keine reguläre Datei` };
    if (stats.size > MAX_BYTES) return { invalid: `${path} ist größer als ${MAX_BYTES} Bytes` };
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_BYTES) return { invalid: `${path} ist größer als ${MAX_BYTES} Bytes` };
    return { request: parseUpdateRequest(buffer.subarray(0, bytesRead).toString("utf8")) };
  } catch (err) {
    return { invalid: `${path}: ${errorMessage(err)}` };
  }
}

/** `unlink` folgt keinem Symlink; vorher wird das Verzeichnis erneut geprüft */
async function removeRequest(path: string, dir: string, ownerUid: number): Promise<void> {
  const dirState = await checkDir(dir, ownerUid);
  if (dirState === "missing") return;
  if (dirState !== "ok") throw new Error(`${path} nicht gelöscht: ${dirState}`);
  try {
    await unlink(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new Error(`${path} nicht gelöscht: ${errorMessage(err)}`, { cause: err });
  }
}
