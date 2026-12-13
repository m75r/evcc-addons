// Lesende Endpunkte: Health, Addon-Liste, Statusmeldungen des Loaders (ohne Login, nur gleiche Origin)
import { isRecord, type AddonDto, type HealthDto } from "@evcc-addons/sdk/internal";
import { readJson, sendJson } from "@evcc-addons/sdk/internal/node";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AddonError } from "../addons/errors.js";
import type { InstalledAddon } from "../addons/store.js";
import type { StatusRegistry } from "../addons/status.js";
import { VERSION } from "../version.js";
import { checkOrigin } from "./auth.js";
import type { ApiContext, Route } from "./context.js";
import { requireMediaType } from "./media-type.js";

const STATUS_BODY_LIMIT = 4096;

export function toAddonDto(addon: InstalledAddon, status: StatusRegistry): AddonDto {
  const { id, name, version, description, entry, apiVersion, server } = addon.manifest;
  return {
    id,
    name,
    version,
    description: description ?? null,
    entry,
    apiVersion,
    hasServer: server !== undefined,
    hasData: addon.hasData,
    enabled: addon.enabled,
    error: status.get(id),
    settings: addon.manifest.settings ?? [],
    settingValues: addon.settings,
  };
}

function health(_req: IncomingMessage, res: ServerResponse): void {
  sendJson(res, 200, { status: "ok", version: VERSION } satisfies HealthDto);
}

/** Gleicht vorher die Server-Teile ab, z. B. nach einer Installation per CLI */
async function list(_req: IncomingMessage, res: ServerResponse, ctx: ApiContext): Promise<void> {
  await ctx.serverAddons.reconcile();
  const addons = await ctx.store.list();
  sendJson(
    res,
    200,
    addons.map((addon) => toAddonDto(addon, ctx.status)),
  );
}

/**
 * Startfehler meldet der Loader auch ohne Login. Gleiche Origin und JSON verhindern, dass fremde Seiten
 * Fehler setzen oder löschen: Ein Cross-Origin-POST mit JSON braucht einen Preflight, den der Proxy ablehnt.
 */
async function reportStatus(
  req: IncomingMessage,
  res: ServerResponse,
  ctx: ApiContext,
  [id]: string[],
): Promise<void> {
  checkOrigin(req);
  requireMediaType(req, ["application/json"], "Erwartet JSON (application/json)");
  const body = await readJson(req, STATUS_BODY_LIMIT);
  if (!isRecord(body) || typeof body.ok !== "boolean") {
    throw new AddonError("body-invalid", "Erwartet { ok: boolean, message?: string }");
  }
  await ctx.store.get(id);
  const message = typeof body.message === "string" ? body.message : undefined;
  ctx.status.report(id, { ok: body.ok, message });
  if (!body.ok) ctx.logger.warn("addon failed to start", { id, error: ctx.status.get(id) });
  res.writeHead(204).end();
}

export const readRoutes: Route[] = [
  { method: "GET", pattern: /^\/addons-api\/health$/, handler: health },
  { method: "GET", pattern: /^\/addons-api\/addons$/, handler: list },
  { method: "POST", pattern: /^\/addons-api\/addons\/([^/]+)\/status$/, handler: reportStatus },
];
