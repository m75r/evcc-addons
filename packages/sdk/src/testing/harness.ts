// Schlanke ServerApi für Unit-Tests von Server-Addons: Routen über echtes HTTP, tmp-Datenordner
import type { SettingValues } from "../index.js";
import { HttpError, addonFailureMessage } from "../internal/errors.js";
import { readJson, sendError, sendJson } from "../internal/node.js";
import { originMatches, originMismatchMessage } from "../internal/origin.js";
import { checkRoute, requireRoute } from "../internal/routes.js";
import { createServerSettings } from "../internal/server-settings.js";
import type { ServerApi, ServerHandler, ServerLogger } from "../server.js";
import { mkdtemp } from "node:fs/promises";
import http, { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestLogger } from "./logfmt.js";

export { createTestLogger, formatLine, type TestLogger } from "./logfmt.js";

export interface TestServerApiOptions {
  id?: string;
  version?: string;
  /** Ergebnis von `auth.check`/`auth.require` bei passender Origin, Standard true */
  admin?: boolean;
  settings?: SettingValues;
  /** Standard: neuer tmp-Ordner */
  dataDir?: string;
  /** Standard: eine Adresse, unter der nichts antwortet */
  evccUrl?: string;
}

export interface TestResponse {
  status: number;
  /** JSON, sonst Text; null ohne Inhalt */
  body: unknown;
  headers: Headers;
}

export interface TestServerApi {
  api: ServerApi;
  dataDir: string;
  /** logfmt-Zeilen, jede mit `addon=<id>` */
  logs: string[];
  setAdmin(admin: boolean): void;
  /** Setzt die Werte und ruft `settings.onChange` auf */
  setSettings(values: SettingValues): void;
  /**
   * Anfrage auf einen Sub-Pfad, z. B. `request("POST", "/", { … })`; `headers` ergänzt die Anfrage,
   * z. B. `{ origin: "http://evil.example" }` für den Fall einer fremden Seite
   */
  request(
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<TestResponse>;
  /** Beendet den HTTP-Server (nach jedem Test aufrufen) */
  close(): Promise<void>;
}

/** Fehler aus `httpError` und `auth.require`, beantwortet mit `{ error: { code, message } }` */
export class TestHttpError extends HttpError {
  override name = "TestHttpError";

  constructor(status: number, code: string, message: string) {
    super(status, code, message);
  }
}

interface TestRoute {
  method: string;
  pattern: RegExp;
  handler: ServerHandler;
}

interface HarnessState {
  id: string;
  admin: boolean;
  routes: TestRoute[];
  server: Server | null;
  logger: ServerLogger;
}

export async function createTestServerApi(opts: TestServerApiOptions = {}): Promise<TestServerApi> {
  const id = opts.id ?? "test-addon";
  const dataDir = opts.dataDir ?? (await mkdtemp(join(tmpdir(), `${id}-data-`)));
  const { logger, lines } = createTestLogger({ addon: id });
  const state: HarnessState = { id, admin: opts.admin ?? true, routes: [], server: null, logger };
  const settings = createSettings(opts.settings ?? {}, logger);
  const api = createApi({ ...apiBase(id, dataDir, opts), logger, settings: settings.api }, state);
  return {
    api,
    dataDir,
    logs: lines,
    setAdmin: (admin) => void (state.admin = admin),
    setSettings: settings.emit,
    request: (method, path, body, headers) => request(state, method, path, body, headers),
    close: () => close(state),
  };
}

/** Vollständige `ServerApi`: Routen (geprüft wie im Proxy) und Login-Zustand aus `state` */
function createApi(base: Omit<ServerApi, "route" | "auth">, state: HarnessState): ServerApi {
  return {
    ...base,
    route: (method, pattern, handler) =>
      void state.routes.push(checkRoute<ServerHandler>(method, pattern, handler)),
    auth: createAuth(state),
  };
}

function apiBase(id: string, dataDir: string, opts: TestServerApiOptions) {
  return {
    id,
    version: opts.version ?? "0.0.0",
    dataDir,
    evccUrl: opts.evccUrl ?? "http://127.0.0.1:9",
    http: { readJson, sendJson },
    httpError: (status: number, code: string, message: string) =>
      new TestHttpError(status, code, message),
  };
}

/** Wie im Proxy: erst die Origin (fremde Seite → false bzw. 403), dann der Login-Zustand */
function createAuth(state: HarnessState): ServerApi["auth"] {
  return {
    check: (req) => Promise.resolve(originMatches(req.headers) && state.admin),
    require: (req) => {
      if (!originMatches(req.headers)) {
        return Promise.reject(
          new TestHttpError(403, "origin-mismatch", originMismatchMessage(req.headers)),
        );
      }
      if (state.admin) return Promise.resolve();
      return Promise.reject(
        new TestHttpError(401, "login-required", "Bitte in evcc als Admin anmelden"),
      );
    },
  };
}

/** Wie im Proxy: Fehler eines Listeners landen als warn-Zeile im Log, andere Listener laufen weiter */
function createSettings(initial: SettingValues, logger: ServerLogger) {
  return createServerSettings(initial, (err) =>
    logger.warn("server addon settings listener failed", { error: errorMessage(err) }),
  );
}

async function request(
  state: HarnessState,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<TestResponse> {
  const base = await ensureServer(state);
  const json: Record<string, string> =
    body === undefined ? {} : { "content-type": "application/json" };
  const res = await fetch(base + path, {
    method,
    headers: { ...json, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: parseBody(text), headers: res.headers };
}

function parseBody(text: string): unknown {
  if (text === "") return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function ensureServer(state: HarnessState): Promise<string> {
  if (!state.server) {
    const server = http.createServer((req, res) => void dispatch(state, req, res));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    state.server = server;
  }
  return `http://127.0.0.1:${(state.server.address() as AddressInfo).port}`;
}

function close(state: HarnessState): Promise<void> {
  const server = state.server;
  state.server = null;
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

/** Wie der Proxy: Route nach Methode und Sub-Pfad, Fehler als `{ error: { code, message } }` */
async function dispatch(state: HarnessState, req: IncomingMessage, res: ServerResponse) {
  const subPath = (req.url ?? "/").split("?")[0] || "/";
  try {
    const { route, params } = requireRoute(state.routes, req.method ?? "GET", subPath);
    await route.handler(req, res, params);
  } catch (err) {
    if (res.headersSent) return void res.destroy();
    const known = knownError(state, subPath, err);
    sendError(res, known.status, known.code, known.message);
  }
}

/** Bekannte Fehler bleiben; unbekannte werden wie im Proxy geloggt und zu 500 `internal` ohne Details */
function knownError(state: HarnessState, path: string, err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  const error = errorMessage(err);
  state.logger.error("server addon request failed", { path, error });
  return new TestHttpError(500, "internal", addonFailureMessage(state.id));
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
