// Anforderung (Proxy → Root-Updater) und Status (Updater → Proxy) der Plattform-Aktualisierung
import { VERSION_PATTERN, isRecord, type UpdateStatus } from "@evcc-addons/sdk/internal";
import { writeAtomic } from "../fs.js";

export type UpdateState = UpdateStatus["state"];

export interface UpdateRequest {
  /** /^[0-9a-f]{8,32}$/ */
  id: string;
  /** erfüllt VERSION_PATTERN */
  version: string;
}

/** StateDirectory des Updaters, gehört root (root:root 0755) */
export const UPDATE_STATUS_DIR = "/var/lib/evcc-addons-update";
/**
 * Anforderungsverzeichnis (root:evcc-addons 1730, angelegt von postinstall.sh): Der Proxy darf darin nur
 * Dateien anlegen, das Verzeichnis selbst aber weder ersetzen noch umbenennen. Die Path-Unit überwacht
 * `UPDATE_REQUEST_DIR/UPDATE_REQUEST_FILE`.
 */
export const UPDATE_REQUEST_DIR = `${UPDATE_STATUS_DIR}/request`;
export const UPDATE_REQUEST_FILE = "request.json";
export const UPDATE_STATUS_FILE = "status.json";

const ID_PATTERN = /^[0-9a-f]{8,32}$/;
const STATES: readonly UpdateState[] = ["downloading", "installing", "done", "failed"];

/** Wirft bei ungültigem Inhalt; die Meldung nennt den Inhalt nie (er stammt vom Proxy-User) */
export function parseUpdateRequest(text: string): UpdateRequest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Anforderung ist kein JSON");
  }
  if (!isRecord(raw)) throw new Error("Anforderung ist kein JSON-Objekt");
  if (typeof raw.id !== "string" || !ID_PATTERN.test(raw.id)) {
    throw new Error("Anforderung hat keine gültige id");
  }
  if (typeof raw.version !== "string" || !VERSION_PATTERN.test(raw.version)) {
    throw new Error("Anforderung hat keine gültige Version");
  }
  return { id: raw.id, version: raw.version };
}

/** null bei unlesbarem oder unvollständigem Inhalt */
export function parseUpdateStatus(text: string): UpdateStatus | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || !isStatusRecord(raw)) return null;
  const { id, state, version, at } = raw;
  return typeof raw.message === "string"
    ? { id, state, version, at, message: raw.message }
    : { id, state, version, at };
}

function isStatusRecord(
  raw: Record<string, unknown>,
): raw is Record<string, unknown> & UpdateStatus {
  return (
    typeof raw.id === "string" &&
    typeof raw.version === "string" &&
    typeof raw.at === "string" &&
    STATES.includes(raw.state as UpdateState)
  );
}

/**
 * Schreibt `status.json` atomar über eine Temp-Datei und `rename`; ersetzt dabei auch einen Symlink,
 * ohne dessen Ziel anzufassen. `dir` wird bei Bedarf angelegt (0755).
 */
export async function writeUpdateStatus(dir: string, status: UpdateStatus): Promise<void> {
  await writeAtomic(dir, UPDATE_STATUS_FILE, JSON.stringify(status) + "\n", 0o755);
}
