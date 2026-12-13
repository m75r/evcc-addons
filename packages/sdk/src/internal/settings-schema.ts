// Schema der Einstellungen in addon.json (`settings`); Fehler sind `manifest-invalid` mit Status 400
import type { SelectSettingDef, SettingDef, SettingOption } from "../index.js";
import { manifestInvalid, parseLocalized } from "./manifest.js";
import { isRecord } from "./util.js";

const KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/;
const MAX_SETTINGS = 20;
const MAX_OPTIONS = 20;
const MAX_OPTION_LENGTH = 40;

/** Prüft `settings` aus addon.json; Fehler nennen den Pfad, z. B. `settings[0].key` */
export function parseSettingDefs(raw: unknown): SettingDef[] {
  if (!Array.isArray(raw)) throw manifestInvalid("settings", "muss eine Liste sein");
  if (raw.length > MAX_SETTINGS) {
    throw manifestInvalid("settings", `darf höchstens ${MAX_SETTINGS} Einträge haben`);
  }
  const defs = raw.map((entry: unknown, index) => parseDef(entry, `settings[${index}]`));
  assertUnique(
    defs.map((def) => def.key),
    (index) => `settings[${index}].key`,
  );
  return defs;
}

function parseDef(raw: unknown, path: string): SettingDef {
  if (!isRecord(raw)) throw manifestInvalid(path, "muss ein Objekt sein");
  if (typeof raw.key !== "string" || !KEY_PATTERN.test(raw.key)) {
    throw manifestInvalid(
      `${path}.key`,
      "muss 1–40 Zeichen a-z, A-Z, 0-9, _ und - haben, mit Buchstabe vorn",
    );
  }
  const base = { key: raw.key, label: parseLocalized(`${path}.label`, raw.label) };
  if (raw.type === "boolean") {
    if (typeof raw.default !== "boolean")
      throw manifestInvalid(`${path}.default`, "muss true oder false sein");
    return { ...base, type: "boolean", default: raw.default };
  }
  if (raw.type === "select") return parseSelect(base, raw, path);
  throw manifestInvalid(`${path}.type`, 'muss "boolean" oder "select" sein');
}

function parseSelect(
  base: Pick<SelectSettingDef, "key" | "label">,
  raw: Record<string, unknown>,
  path: string,
): SelectSettingDef {
  const options = parseOptions(raw.options, `${path}.options`);
  if (!options.some((option) => option.value === raw.default)) {
    throw manifestInvalid(`${path}.default`, "muss eine der options sein");
  }
  return { ...base, type: "select", default: raw.default as string, options };
}

function parseOptions(raw: unknown, path: string): SettingOption[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_OPTIONS) {
    throw manifestInvalid(path, `muss eine Liste mit 1–${MAX_OPTIONS} Einträgen sein`);
  }
  const options = raw.map((entry: unknown, index) => parseOption(entry, `${path}[${index}]`));
  assertUnique(
    options.map((option) => option.value),
    (index) => `${path}[${index}].value`,
  );
  return options;
}

function parseOption(entry: unknown, path: string): SettingOption {
  if (!isRecord(entry)) throw manifestInvalid(path, "muss ein Objekt sein");
  const { value } = entry;
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_OPTION_LENGTH) {
    throw manifestInvalid(`${path}.value`, `muss ein Text mit 1–${MAX_OPTION_LENGTH} Zeichen sein`);
  }
  return { value, label: parseLocalized(`${path}.label`, entry.label) };
}

function assertUnique(values: string[], pathOf: (index: number) => string): void {
  const index = values.findIndex((value, i) => values.indexOf(value) !== i);
  if (index >= 0) throw manifestInvalid(pathOf(index), `"${values[index]}" ist doppelt`);
}
