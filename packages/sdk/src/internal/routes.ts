// Routen der Server-Teile: Prüfung beim Registrieren und Abgleich einer Anfrage (Proxy, Harness)
import { HttpError } from "./errors.js";
import { safeDecode } from "./util.js";

/** Erlaubte Methoden für `server.route` (wie `ServerHttpMethod`) */
export const ROUTE_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export type RouteMethod = (typeof ROUTE_METHODS)[number];

export interface CheckedRoute<H> {
  method: RouteMethod;
  pattern: RegExp;
  handler: H;
}

export interface RouteMatch<R> {
  route: R;
  /** Gruppen des Musters, dekodiert; fehlende optionale Gruppen als "" */
  params: string[];
}

/** Prüft die Route; ohne Flags `g`/`y`, damit `exec` keinen Zustand behält */
export function checkRoute<H>(
  method: unknown,
  pattern: unknown,
  handler: unknown,
): CheckedRoute<H> {
  if (typeof method !== "string" || !(ROUTE_METHODS as readonly string[]).includes(method)) {
    const allowed = ROUTE_METHODS.join(", ");
    throw new Error(`route: ungültige Methode ${String(method)} (erlaubt: ${allowed})`);
  }
  if (!(pattern instanceof RegExp)) throw new Error("route: pattern muss ein RegExp sein");
  if (typeof handler !== "function") throw new Error("route: handler muss eine Funktion sein");
  return {
    method: method as RouteMethod,
    pattern: new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")),
    handler: handler as H,
  };
}

/**
 * Erste Route, deren Muster auf `path` passt und deren Methode stimmt (`*` passt auf jede);
 * passt nur der Pfad, `"method-not-allowed"`, sonst null
 */
export function matchRoute<R extends { method: string; pattern: RegExp }>(
  routes: readonly R[],
  method: string,
  path: string,
): RouteMatch<R> | "method-not-allowed" | null {
  let pathMatched = false;
  for (const route of routes) {
    const result = route.pattern.exec(path);
    if (!result) continue;
    pathMatched = true;
    if (route.method !== "*" && route.method !== method) continue;
    return { route, params: result.slice(1).map((param) => safeDecode(param ?? "")) };
  }
  return pathMatched ? "method-not-allowed" : null;
}

/** Wie `matchRoute` für die Server-Teile: wirft 405 `method-not-allowed` bzw. 404 `not-found` */
export function requireRoute<R extends { method: string; pattern: RegExp }>(
  routes: readonly R[],
  method: string,
  path: string,
): RouteMatch<R> {
  const match = matchRoute(routes, method, path);
  if (match === "method-not-allowed") {
    throw new HttpError(405, "method-not-allowed", `${method} nicht erlaubt`);
  }
  if (!match) throw new HttpError(404, "not-found", `Unbekannter Pfad ${path}`);
  return match;
}
