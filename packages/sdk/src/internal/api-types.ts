// Antworttypen der Verwaltungs-API /addons-api: der Proxy typisiert damit seine Antworten, der Loader liest sie
import type { Localized, SettingDef, SettingValues } from "../index.js";

/** Installiertes Addon (GET /addons-api/addons, PATCH-Antworten, `addon` nach einer Installation) */
export interface AddonDto {
  id: string;
  name: Localized;
  version: string;
  description: Localized | null;
  entry: string;
  apiVersion: number;
  /** Das Addon hat einen Server-Teil (server.mjs) */
  hasServer: boolean;
  /** Im Datenordner des Addons liegen Dateien, die beim Deinstallieren gelöscht werden */
  hasData: boolean;
  enabled: boolean;
  error: string | null;
  /** Schema aus addon.json, sonst [] */
  settings: SettingDef[];
  /** Werte, mit Defaults aufgelöst */
  settingValues: SettingValues;
}

/** Warum die Verwaltung nicht möglich ist */
export type SessionReason =
  "login-required" | "admin-password-missing" | "demo-mode" | "evcc-unreachable";

/** GET /addons-api/session */
export interface SessionDto {
  canManage: boolean;
  reason: SessionReason | null;
}

/** 201 nach einer Installation (Upload und Katalog) */
export interface InstallDto {
  addon: AddonDto;
  previousVersion: string | null;
}

export type CatalogStatus =
  "available" | "installed" | "update" | "newer-installed" | "incompatible";

/** Eintrag des Katalogs mit Zustand gegenüber der installierten Version (ohne url, sha256, homepage) */
export interface CatalogEntryDto {
  id: string;
  name: Localized;
  description: Localized;
  version: string;
  apiVersion: number;
  status: CatalogStatus;
  installedVersion: string | null;
}

/** Status des Root-Updaters zu einem Lauf (`id` aus POST /addons-api/platform/update) */
export interface UpdateStatus {
  id: string;
  state: "downloading" | "installing" | "done" | "failed";
  version: string;
  message?: string;
  /** ISO-Zeitpunkt der letzten Änderung */
  at: string;
}

/** Stand der Plattform gegenüber dem neuesten Release (GET /addons-api/platform, nur Admins) */
export interface PlatformDto {
  current: string;
  latest: {
    version: string;
    publishedAt: string;
    notesUrl: string;
    /** .deb des Releases, null ohne Prüfsumme */
    downloadUrl: string | null;
  } | null;
  updateAvailable: boolean;
  /** Installation über den Root-Updater des Debian-Pakets möglich */
  canInstall: boolean;
  /** Abruf bei GitHub fehlgeschlagen */
  checkError: { code: string; message: string } | null;
  /** Letzter Status des Updaters, null ohne Lauf */
  update: UpdateStatus | null;
}

/** GET /addons-api/health */
export interface HealthDto {
  status: string;
  version: string;
}
