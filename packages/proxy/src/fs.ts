// Dateisystem-Helfer des Proxys
import { randomBytes } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errorMessage } from "./util.js";

/**
 * Schreibt `dir/name` atomar: Temp-Datei mit `wx` (folgt keinem vorhandenen Symlink), Modus 0644,
 * dann `rename`; ersetzt so auch einen Symlink, ohne dessen Ziel anzufassen. `dir` wird bei Bedarf
 * mit `dirMode` angelegt, die Temp-Datei bei einem Fehler entfernt.
 */
export async function writeAtomic(
  dir: string,
  name: string,
  content: string,
  dirMode: number,
): Promise<void> {
  const tmp = join(dir, `${name}.${randomBytes(6).toString("hex")}.tmp`);
  try {
    await mkdir(dir, { recursive: true, mode: dirMode });
    await writeFile(tmp, content, { flag: "wx", mode: 0o644 });
    await rename(tmp, join(dir, name));
  } catch (err) {
    await rm(tmp, { force: true });
    throw new Error(`${join(dir, name)} nicht geschrieben: ${errorMessage(err)}`, { cause: err });
  }
}
