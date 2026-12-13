import { readdir } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestServerApi, type TestServerApi } from "../src/testing/harness.js";

let harness: TestServerApi;

afterEach(() => harness.close());

async function setup(admin = true) {
  harness = await createTestServerApi({ id: "demo", admin, settings: { greeting: "hallo" } });
  const { api } = harness;
  api.route("GET", /^\/$/, (_req, res) => api.http.sendJson(res, 200, { root: true }));
  api.route("GET", /^\/items\/([^/]+)$/, (_req, res, [item]) =>
    api.http.sendJson(res, 200, { item }),
  );
  api.route("POST", /^\/echo$/, async (req, res) => {
    api.http.sendJson(res, 200, await api.http.readJson(req, 100));
  });
  api.route("GET", /^\/admin$/, async (req, res) => {
    await api.auth.require(req);
    api.http.sendJson(res, 200, { admin: true });
  });
  api.route("GET", /^\/check$/, async (req, res) =>
    api.http.sendJson(res, 200, { admin: await api.auth.check(req) }),
  );
  api.route("GET", /^\/conflict$/, () => {
    throw api.httpError(409, "x", "Konflikt");
  });
  return api;
}

describe("createTestServerApi", () => {
  it("leitet Anfragen an die Routen weiter und dekodiert Gruppen", async () => {
    await setup();
    expect(await harness.request("GET", "/")).toMatchObject({ status: 200, body: { root: true } });
    expect((await harness.request("GET", "/items/a%20b?x=1")).body).toEqual({ item: "a b" });
    expect((await harness.request("POST", "/echo", { a: 1 })).body).toEqual({ a: 1 });
  });

  it("antwortet 404 bei unbekanntem Pfad und 405 bei falscher Methode", async () => {
    await setup();
    expect((await harness.request("GET", "/nix")).status).toBe(404);
    expect((await harness.request("DELETE", "/")).status).toBe(405);
  });

  it("antwortet ohne Admin mit 401 auf auth.require", async () => {
    await setup(false);
    const res = await harness.request("GET", "/admin");
    expect(res).toMatchObject({ status: 401, body: { error: { code: "login-required" } } });
    harness.setAdmin(true);
    expect((await harness.request("GET", "/admin")).status).toBe(200);
  });

  it("prüft bei auth.check und auth.require die Origin wie der Proxy", async () => {
    await setup();
    const foreign = { origin: "http://evil.example" };
    expect((await harness.request("GET", "/check", undefined, foreign)).body).toEqual({
      admin: false,
    });
    const denied = await harness.request("GET", "/admin", undefined, foreign);
    expect(denied).toMatchObject({ status: 403, body: { error: { code: "origin-mismatch" } } });
    expect((await harness.request("GET", "/check")).body).toEqual({ admin: true });
    expect((await harness.request("GET", "/admin")).status).toBe(200);
  });

  it("bildet httpError auf Status und Code ab, zu große Bodys auf 413", async () => {
    await setup();
    expect(await harness.request("GET", "/conflict")).toMatchObject({
      status: 409,
      body: { error: { code: "x", message: "Konflikt" } },
    });
    const big = await harness.request("POST", "/echo", { text: "x".repeat(200) });
    expect(big).toMatchObject({ status: 413, body: { error: { code: "too-large" } } });
  });

  it("ruft onChange bei setSettings auf", async () => {
    const api = await setup();
    const cb = vi.fn();
    api.settings.onChange(cb);
    expect(api.settings.get("greeting")).toBe("hallo");
    harness.setSettings({ greeting: "servus" });
    expect(cb).toHaveBeenCalledWith({ greeting: "servus" });
    expect(api.settings.all()).toEqual({ greeting: "servus" });
  });

  it("legt einen leeren Datenordner an und loggt mit addon=<id>", async () => {
    const api = await setup();
    expect(await readdir(harness.dataDir)).toEqual([]);
    api.logger.info("hallo", { x: "a b" });
    expect(harness.logs).toEqual(['level=info msg=hallo addon=demo x="a b"']);
  });

  it("prüft Routen wie der Proxy", async () => {
    const api = await setup();
    expect(() => api.route("OPTIONS" as "GET", /^\/x$/, () => undefined)).toThrow(
      "route: ungültige Methode OPTIONS (erlaubt: GET, POST, PUT, PATCH, DELETE)",
    );
    expect(() => api.route("GET", "/x" as unknown as RegExp, () => undefined)).toThrow(
      "route: pattern muss ein RegExp sein",
    );
  });

  it("entfernt die Flags g und y, damit ein Muster bei jeder Anfrage passt", async () => {
    const api = await setup();
    api.route("GET", /^\/global$/g, (_req, res) => api.http.sendJson(res, 200, { ok: true }));
    expect((await harness.request("GET", "/global")).status).toBe(200);
    expect((await harness.request("GET", "/global")).status).toBe(200);
  });

  it("isoliert einen werfenden Settings-Listener und loggt eine warn-Zeile", async () => {
    const api = await setup();
    const cb = vi.fn();
    api.settings.onChange(() => {
      throw new Error("kaputt");
    });
    api.settings.onChange(cb);
    harness.setSettings({ greeting: "servus" });
    expect(cb).toHaveBeenCalledWith({ greeting: "servus" });
    expect(harness.logs).toContain(
      'level=warn msg="server addon settings listener failed" addon=demo error=kaputt',
    );
  });

  it("antwortet bei unbekanntem Fehler 500 internal ohne Details und loggt sie", async () => {
    const api = await setup();
    api.route("GET", /^\/boom$/, () => {
      throw new Error("kaputt");
    });
    const res = await harness.request("GET", "/boom?x=1");
    expect(res).toMatchObject({
      status: 500,
      body: {
        error: {
          code: "internal",
          message: "Interner Fehler im Addon demo, Details im Log von evcc-addons",
        },
      },
    });
    expect(JSON.stringify(res.body)).not.toContain("kaputt");
    expect(harness.logs).toContain(
      'level=error msg="server addon request failed" addon=demo path=/boom error=kaputt',
    );
  });
});
