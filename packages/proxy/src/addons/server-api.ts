// ServerApi für den Server-Teil eines Addons: Routen, Login-Prüfung, JSON-Helfer, Fehler, Einstellungen
import type { AddonManifest, SettingValues } from "@evcc-addons/sdk";
import { checkRoute, createServerSettings } from "@evcc-addons/sdk/internal";
import { readJson, sendJson } from "@evcc-addons/sdk/internal/node";
import type {
  ServerApi,
  ServerAuth,
  ServerHandler,
  ServerHttpMethod,
} from "@evcc-addons/sdk/server";
import { isAdminRequest, requireAdmin } from "../api/auth.js";
import type { Logger } from "../logger.js";
import { errorMessage } from "../util.js";
import { ServerAddonError } from "./server-error.js";

export interface ServerRoute {
  method: ServerHttpMethod;
  pattern: RegExp;
  handler: ServerHandler;
}

export interface ServerApiDeps {
  /** Datenordner des Addons (`addon-data/<id>`) */
  dataDir: string;
  evccUrl: string;
  /** Logger mit dem Feld `addon=<id>` */
  logger: Logger;
  /** Aufgelöste Einstellungen beim Start */
  settings: SettingValues;
}

export interface ServerApiInstance {
  api: ServerApi;
  routes: ServerRoute[];
  /** Gibt gespeicherte Einstellungen an `settings.onChange` weiter */
  emitSettings(values: SettingValues): void;
}

export function createServerApi(manifest: AddonManifest, deps: ServerApiDeps): ServerApiInstance {
  const routes: ServerRoute[] = [];
  const settings = createServerSettings(deps.settings, (err) =>
    deps.logger.warn("server addon settings listener failed", { error: errorMessage(err) }),
  );
  const api: ServerApi = {
    id: manifest.id,
    version: manifest.version,
    dataDir: deps.dataDir,
    evccUrl: deps.evccUrl,
    logger: deps.logger,
    settings: settings.api,
    route: (method, pattern, handler) =>
      void routes.push(checkRoute<ServerHandler>(method, pattern, handler)),
    auth: createAuth(deps.evccUrl),
    http: { readJson, sendJson },
    httpError: (status, code, message) => new ServerAddonError(status, code, message),
  };
  return { api, routes, emitSettings: settings.emit };
}

function createAuth(evccUrl: string): ServerAuth {
  return {
    check: (req) => isAdminRequest(req, evccUrl),
    require: (req) => requireAdmin(req, evccUrl),
  };
}
