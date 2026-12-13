// Routing für /addons-api/* und Abbildung von Fehlern auf HTTP-Status
import { HttpError, INTERNAL_ERROR_MESSAGE, matchRoute } from "@evcc-addons/sdk/internal";
import { sendError } from "@evcc-addons/sdk/internal/node";
import type { IncomingMessage, ServerResponse } from "node:http";
import { redactPath } from "../http/redact.js";
import { errorMessage } from "../util.js";
import type { ApiContext, Route } from "./context.js";

export type ApiRouter = (req: IncomingMessage, res: ServerResponse, path: string) => Promise<void>;

export function createApiRouter(routes: Route[], ctx: ApiContext): ApiRouter {
  return async (req, res, path) => {
    const match = matchRoute(routes, req.method ?? "GET", path);
    if (!match) return sendError(res, 404, "not-found", `Unbekannter Pfad ${path}`);
    if (match === "method-not-allowed")
      return sendError(res, 405, "method-not-allowed", `${req.method} nicht erlaubt`);
    try {
      await match.route.handler(req, res, ctx, match.params);
    } catch (err) {
      handleApiError(req, res, err, ctx);
    }
  };
}

const LINGER_MS = 5000;

/**
 * Der Body wurde nicht (vollständig) gelesen, z. B. bei zu großem Upload oder fehlendem Login.
 * Ein sofortiges Schließen mit ungelesenen Daten löst einen TCP-Reset aus, der beim Client die
 * Antwort verschlucken kann. Daher nach dem Senden den Rest verwerfen (ohne zu puffern) und die
 * Verbindung spätestens nach LINGER_MS schließen.
 */
function lingerAfterResponse(req: IncomingMessage, res: ServerResponse): void {
  res.once("finish", () => {
    const timer = setTimeout(() => req.socket.destroy(), LINGER_MS);
    timer.unref();
    req.once("end", () => clearTimeout(timer));
    req.removeAllListeners("data");
    req.resume();
  });
}

export function handleApiError(
  req: IncomingMessage,
  res: ServerResponse,
  err: unknown,
  ctx: ApiContext,
): void {
  if (res.headersSent) return abortResponse(req, res, err, ctx);
  if (!(err instanceof HttpError)) {
    ctx.logger.error("api request failed", { path: redactPath(req.url), error: errorMessage(err) });
    return sendError(res, 500, "internal", INTERNAL_ERROR_MESSAGE);
  }
  if (!req.complete) lingerAfterResponse(req, res);
  sendError(res, err.status, err.code, err.message);
}

/** Antwort schon begonnen: Fehler loggen und Verbindung schließen */
function abortResponse(req: IncomingMessage, res: ServerResponse, err: unknown, ctx: ApiContext) {
  ctx.logger.error("api response failed", { path: redactPath(req.url), error: errorMessage(err) });
  res.destroy();
}
