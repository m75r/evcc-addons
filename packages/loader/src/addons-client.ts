// Client für die Verwaltungs-API des Proxys (/addons-api)
import type { SettingValues } from "@evcc-addons/sdk";
import type {
  AddonDto,
  CatalogEntryDto,
  HealthDto,
  InstallDto,
  PlatformDto,
  SessionDto,
} from "@evcc-addons/sdk/internal";
import { evccApi, pageBase } from "./evcc-api.js";

export class ApiError extends Error {
  override name = "ApiError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function addonsApiUrl(path: string): string {
  return new URL("addons-api/" + path.replace(/^\/+/, ""), pageBase()).href;
}

/** Fetch mit einheitlicher Fehlerbehandlung (`{ error: { code, message } }`) */
export async function request(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(addonsApiUrl(path), init);
  } catch (err) {
    throw new ApiError(0, "network", `Addon-Proxy nicht erreichbar: ${(err as Error).message}`);
  }
  if (!res.ok) throw await toApiError(res);
  return res;
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string } };
    return new ApiError(
      res.status,
      body.error?.code ?? "unknown",
      body.error?.message ?? res.statusText,
    );
  } catch {
    return new ApiError(res.status, "unknown", `HTTP ${res.status} ${res.statusText}`);
  }
}

export async function listAddons(): Promise<AddonDto[]> {
  const res = await request("addons");
  return (await res.json()) as AddonDto[];
}

export async function reportStatus(id: string, ok: boolean, message?: string): Promise<void> {
  await request(`addons/${encodeURIComponent(id)}/status`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ok, message }),
  });
}

export async function getSession(): Promise<SessionDto> {
  const res = await request("session");
  return (await res.json()) as SessionDto;
}

export async function installAddon(file: Blob): Promise<InstallDto> {
  const res = await request("addons", {
    method: "PUT",
    headers: { "content-type": "application/zip" },
    body: file,
  });
  return (await res.json()) as InstallDto;
}

export async function listCatalog(): Promise<CatalogEntryDto[]> {
  const res = await request("catalog");
  return (await res.json()) as CatalogEntryDto[];
}

/** Der Proxy lädt die ZIP aus dem Katalog und prüft sie; der Browser schickt nur die id */
export async function installFromCatalog(id: string): Promise<InstallDto> {
  const res = await request(`catalog/${encodeURIComponent(id)}/install`, { method: "POST" });
  return (await res.json()) as InstallDto;
}

/** `refresh` umgeht den Cache des Proxys */
export async function getPlatform(refresh = false): Promise<PlatformDto> {
  const res = await request(refresh ? "platform?refresh=1" : "platform");
  return (await res.json()) as PlatformDto;
}

/** Legt die Anforderung für den Root-Updater ab; der Fortschritt kommt über getPlatform */
export async function startPlatformUpdate(version: string): Promise<{ id: string }> {
  const res = await request("platform/update", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version }),
  });
  return (await res.json()) as { id: string };
}

export async function getHealth(): Promise<HealthDto> {
  const res = await request("health");
  return (await res.json()) as HealthDto;
}

export async function setAddonEnabled(id: string, enabled: boolean): Promise<AddonDto> {
  const res = await request(`addons/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  return (await res.json()) as AddonDto;
}

export async function saveAddonSettings(id: string, values: SettingValues): Promise<AddonDto> {
  const res = await request(`addons/${encodeURIComponent(id)}/settings`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ values }),
  });
  return (await res.json()) as AddonDto;
}

export async function uninstallAddon(id: string): Promise<void> {
  await request(`addons/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Anmeldung über den (weitergeleiteten) evcc-Endpunkt; setzt den evcc-Cookie */
export async function login(password: string): Promise<void> {
  let res: Response;
  try {
    res = await evccApi("auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
  } catch (err) {
    throw new ApiError(0, "network", `evcc nicht erreichbar: ${(err as Error).message}`);
  }
  if (res.status === 401) throw new ApiError(401, "wrong-password", "Passwort falsch");
  if (!res.ok) throw new ApiError(res.status, "login-failed", (await res.text()) || res.statusText);
}

/** Alle Aufrufe der Seite „Addons“, austauschbar für Tests */
export interface ManagerClient {
  listAddons: () => Promise<AddonDto[]>;
  getSession: () => Promise<SessionDto>;
  installAddon: (file: Blob) => Promise<InstallDto>;
  listCatalog: () => Promise<CatalogEntryDto[]>;
  installFromCatalog: (id: string) => Promise<InstallDto>;
  setAddonEnabled: (id: string, enabled: boolean) => Promise<AddonDto>;
  saveAddonSettings: (id: string, values: SettingValues) => Promise<AddonDto>;
  uninstallAddon: (id: string) => Promise<void>;
  login: (password: string) => Promise<void>;
  getPlatform: (refresh?: boolean) => Promise<PlatformDto>;
  getHealth: () => Promise<HealthDto>;
  startPlatformUpdate: (version: string) => Promise<{ id: string }>;
}

export const managerClient: ManagerClient = {
  listAddons,
  getSession,
  installAddon,
  listCatalog,
  installFromCatalog,
  setAddonEnabled,
  saveAddonSettings,
  uninstallAddon,
  login,
  getPlatform,
  getHealth,
  startPlatformUpdate,
};
