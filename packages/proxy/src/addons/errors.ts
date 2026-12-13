// Fehler rund um Addons mit stabilem Code für API und Oberfläche
import { HttpError } from "@evcc-addons/sdk/internal";

export type AddonErrorCode =
  | "zip-slip"
  | "zip-invalid"
  | "too-large"
  | "too-many-files"
  | "manifest-missing"
  | "manifest-invalid"
  | "entry-missing"
  | "id-invalid"
  | "version-invalid"
  | "api-version-unsupported"
  | "not-found"
  | "body-invalid"
  | "settings-invalid"
  | "unsupported-media-type"
  | "login-required"
  | "admin-password-missing"
  | "demo-mode"
  | "evcc-unreachable"
  | "origin-mismatch"
  | "catalog-unavailable"
  | "catalog-invalid"
  | "download-failed"
  | "checksum-mismatch"
  | "catalog-mismatch"
  | "catalog-incompatible"
  | "downgrade"
  | "release-unavailable"
  | "release-invalid"
  | "update-unavailable"
  | "update-running";

const STATUS: Partial<Record<AddonErrorCode, number>> = {
  "not-found": 404,
  "catalog-incompatible": 409,
  downgrade: 409,
  "too-large": 413,
  "unsupported-media-type": 415,
  "login-required": 401,
  "admin-password-missing": 403,
  "demo-mode": 403,
  "origin-mismatch": 403,
  "evcc-unreachable": 502,
  "catalog-unavailable": 502,
  "download-failed": 502,
  "checksum-mismatch": 502,
  "catalog-mismatch": 502,
  "release-unavailable": 502,
  "release-invalid": 502,
  "update-unavailable": 409,
  "update-running": 409,
};

/** Fehler der Plattform; der HTTP-Status folgt aus dem Code (Validierungsfehler ergeben 400) */
export class AddonError extends HttpError {
  override name = "AddonError";
  declare readonly code: AddonErrorCode;

  constructor(code: AddonErrorCode, message: string, details: Record<string, string> = {}) {
    super(STATUS[code] ?? 400, code, message, details);
  }
}
