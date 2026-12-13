import { describe, expect, it } from "vitest";
import { HttpError } from "../../src/internal/errors.js";
import { checkRoute, matchRoute, requireRoute } from "../../src/internal/routes.js";

const handler = () => undefined;

describe("checkRoute", () => {
  it("lehnt unbekannte Methoden, Nicht-RegExp und fehlende Handler ab", () => {
    expect(() => checkRoute("OPTIONS", /^\/$/, handler)).toThrow(
      "route: ungültige Methode OPTIONS (erlaubt: GET, POST, PUT, PATCH, DELETE)",
    );
    expect(() => checkRoute("GET", "/", handler)).toThrow("route: pattern muss ein RegExp sein");
    expect(() => checkRoute("GET", /^\/$/, undefined)).toThrow(
      "route: handler muss eine Funktion sein",
    );
  });

  it("entfernt die Flags g und y und behält die übrigen", () => {
    const route = checkRoute("GET", /^\/a$/giy, handler);
    expect(route.pattern.flags).toBe("i");
    expect(route).toMatchObject({ method: "GET", handler });
  });
});

describe("matchRoute", () => {
  const routes = [
    { method: "GET", pattern: /^\/items\/([^/]+)(?:\/(x))?$/ },
    { method: "*", pattern: /^\/any$/ },
  ];

  it("liefert die Route mit dekodierten Parametern, fehlende Gruppen als leeren Text", () => {
    expect(matchRoute(routes, "GET", "/items/a%20b")).toEqual({
      route: routes[0],
      params: ["a b", ""],
    });
    expect(matchRoute(routes, "GET", "/items/%E0")).toMatchObject({ params: ["%E0", ""] });
  });

  it("meldet eine falsche Methode und liefert null ohne Treffer", () => {
    expect(matchRoute(routes, "POST", "/items/a")).toBe("method-not-allowed");
    expect(matchRoute(routes, "GET", "/nix")).toBeNull();
  });

  it("lässt bei Methode * jede Methode zu", () => {
    expect(matchRoute(routes, "DELETE", "/any")).toMatchObject({ route: routes[1], params: [] });
  });
});

describe("requireRoute", () => {
  const routes = [{ method: "GET", pattern: /^\/a$/ }];

  it("liefert den Treffer oder wirft 405 bzw. 404 als HttpError", () => {
    expect(requireRoute(routes, "GET", "/a")).toEqual({ route: routes[0], params: [] });
    expect(() => requireRoute(routes, "POST", "/a")).toThrow(
      new HttpError(405, "method-not-allowed", "POST nicht erlaubt"),
    );
    expect(() => requireRoute(routes, "GET", "/b")).toThrow(
      expect.objectContaining({ status: 404, code: "not-found", message: "Unbekannter Pfad /b" }),
    );
  });
});
