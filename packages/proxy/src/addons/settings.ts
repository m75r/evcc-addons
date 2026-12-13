// Werte der Einstellungen von Addons: gespeicherte und neue Werte gegen das Schema aus addon.json prüfen
import type { SettingDef, SettingValue, SettingValues } from "@evcc-addons/sdk";
import { isRecord } from "@evcc-addons/sdk/internal";
import { AddonError } from "./errors.js";

/** Nur bekannte Schlüssel mit gültigem Wert, ohne Defaults; `stored` darf beliebig sein */
export function keepValidValues(defs: SettingDef[], stored: unknown): SettingValues {
  if (!isRecord(stored)) return {};
  const values: SettingValues = {};
  for (const def of defs) {
    const value = Object.hasOwn(stored, def.key) ? stored[def.key] : undefined;
    if (problemOf(def, value) === null) values[def.key] = value as SettingValue;
  }
  return values;
}

/** Gespeicherte gültige Werte, fehlende mit `default` */
export function resolveSettingValues(defs: SettingDef[], stored: unknown): SettingValues {
  const defaults = Object.fromEntries(defs.map((def) => [def.key, def.default]));
  return { ...defaults, ...keepValidValues(defs, stored) };
}

/** Prüft neue Werte (Teilmenge erlaubt), sonst `settings-invalid` mit „<key>: …“ */
export function validateSettingValues(defs: SettingDef[], input: unknown): SettingValues {
  if (!isRecord(input)) throw new AddonError("settings-invalid", "values: muss ein Objekt sein");
  const values: SettingValues = {};
  for (const [key, value] of Object.entries(input)) {
    const def = defs.find((candidate) => candidate.key === key);
    const problem = def ? problemOf(def, value) : "unbekannte Einstellung";
    if (problem !== null) throw new AddonError("settings-invalid", `${key}: ${problem}`, { key });
    values[key] = value as SettingValue;
  }
  return values;
}

/** Beschreibung des Problems mit `value`, `null` wenn gültig */
function problemOf(def: SettingDef, value: unknown): string | null {
  if (def.type === "boolean")
    return typeof value === "boolean" ? null : "muss true oder false sein";
  if (typeof value !== "string") return "muss ein Text sein";
  if (!def.options.some((option) => option.value === value)) {
    return `unbekannte Option ${JSON.stringify(value)}`;
  }
  return null;
}
