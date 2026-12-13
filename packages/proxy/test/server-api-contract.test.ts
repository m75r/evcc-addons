// Vertragstest: createServerApi (Proxy) und createTestServerApi (SDK-Harness) verhalten sich gleich
import { FAKE_COOKIE, startFakeEvcc, type FakeEvcc } from "@evcc-addons/sdk/testing/fake-evcc";
import { createTestServerApi, type TestServerApi } from "@evcc-addons/sdk/testing/harness";
import type { ServerActivateFn } from "@evcc-addons/sdk/server";
import { strToU8 } from "fflate";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startTestProxy, tempDir, type TestProxy } from "./helpers.js";
import { addonZip } from "./zip-fixtures.js";

/** Derselbe Server-Teil für Proxy und Harness */
const ADDON = String.raw`
export function activateServer(server) {
  server.route("POST", /^\/echo$/, async (req, res) =>
    server.http.sendJson(res, 200, await server.http.readJson(req, 100)));
  server.route("GET", /^\/bad$/, () => { throw server.httpError(400, "bad-input", "Falsche Eingabe"); });
  server.route("GET", /^\/boom$/, () => { throw new Error("boom"); });
  server.route("GET", /^\/check$/, async (req, res) =>
    server.http.sendJson(res, 200, { admin: await server.auth.check(req) }));
  server.route("GET", /^\/admin$/, async (req, res) => {
    await server.auth.require(req);
    server.http.sendJson(res, 200, { admin: true });
  });
  server.settings.onChange(() => { throw new Error("kaputt"); });
}`;

const FOREIGN = { origin: "http://evil.example" };

const INVALID_ROUTE = `export function activateServer(server) { server.route("OPTIONS", /^\\/$/, () => {}); }`;

interface Reply {
  status: number;
  body: unknown;
}

let evcc: FakeEvcc;
let proxy: TestProxy;
let harness: TestServerApi;

beforeEach(async () => {
  evcc = await startFakeEvcc();
  proxy = await startTestProxy(evcc.url);
  harness = await createTestServerApi({ id: "srv" });
});

afterEach(async () => {
  await harness.close();
  await proxy.proxy.stop();
  await evcc.stop();
});

/** Installiert `code` als server.mjs im Proxy und startet den Server-Teil */
async function startInProxy(code: string): Promise<void> {
  const zip = addonZip(
    { id: "srv", apiVersion: 2, server: "server.mjs" },
    { "server.mjs": strToU8(code) },
  );
  await proxy.proxy.store.install(zip);
  await proxy.proxy.serverAddons.sync("srv");
}

/** Lädt `code` als Modul und ruft activateServer mit der API des Harness auf */
async function startInHarness(code: string): Promise<void> {
  const file = join(await tempDir(), "server.mjs");
  await writeFile(file, code);
  const mod = (await import(pathToFileURL(file).href)) as { activateServer: ServerActivateFn };
  await mod.activateServer(harness.api);
}

async function proxyRequest(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Reply> {
  const json: Record<string, string> =
    body === undefined ? {} : { "content-type": "application/json" };
  const res = await fetch(`${proxy.url}/addons-api/ext/srv${path}`, {
    method,
    headers: { ...json, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as unknown };
}

async function harnessRequest(
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<Reply> {
  const { status, body: json } = await harness.request(method, path, body, headers);
  return { status, body: json };
}

/** Status und Fehlercode; die Meldung zu `origin-mismatch` nennt den Host und damit den Port */
function outline({ status, body }: Reply): unknown {
  const error = (body as { error?: { code?: string } } | null)?.error;
  return error ? { status, code: error.code } : { status, body };
}

describe("Vertrag createServerApi ↔ createTestServerApi", () => {
  it("wirft bei einer ungültigen Route dieselbe Meldung", async () => {
    const message = "route: ungültige Methode OPTIONS (erlaubt: GET, POST, PUT, PATCH, DELETE)";
    await startInProxy(INVALID_ROUTE);
    expect(proxy.proxy.status.get("srv")).toBe(`Server-Teil: ${message}`);
    await expect(startInHarness(INVALID_ROUTE)).rejects.toThrow(message);
  });

  it.each([
    ["200 echo", "POST", "/echo", { a: 1 }],
    ["404 unbekannter Pfad", "GET", "/nix", undefined],
    ["405 falsche Methode", "DELETE", "/echo", undefined],
    ["413 Body über dem Limit", "POST", "/echo", { text: "x".repeat(200) }],
    ["400 httpError", "GET", "/bad", undefined],
    ["500 unbekannter Fehler", "GET", "/boom", undefined],
  ])("antwortet gleich: %s", async (_label, method, path, body) => {
    await startInProxy(ADDON);
    await startInHarness(ADDON);
    const fromProxy = await proxyRequest(method, path, body);
    expect(await harnessRequest(method, path, body)).toEqual(fromProxy);
  });

  it("antwortet bei 500 ohne Ausnahmemeldung", async () => {
    await startInProxy(ADDON);
    const reply = await proxyRequest("GET", "/boom");
    expect(reply.body).toEqual({
      error: {
        code: "internal",
        message: "Interner Fehler im Addon srv, Details im Log von evcc-addons",
      },
    });
  });

  it.each([
    ["auth.check ohne Origin", "/check", {}, { status: 200, body: { admin: true } }],
    ["auth.check mit fremder Origin", "/check", FOREIGN, { status: 200, body: { admin: false } }],
    ["auth.require ohne Origin", "/admin", {}, { status: 200, body: { admin: true } }],
    [
      "auth.require mit fremder Origin",
      "/admin",
      FOREIGN,
      { status: 403, code: "origin-mismatch" },
    ],
  ])("prüft Login und Origin gleich: %s", async (_label, path, origin, expected) => {
    await startInProxy(ADDON);
    await startInHarness(ADDON);
    const headers = { cookie: FAKE_COOKIE, ...origin };
    const fromProxy = outline(await proxyRequest("GET", path, undefined, headers));
    expect(fromProxy).toEqual(expected);
    expect(outline(await harnessRequest("GET", path, undefined, headers))).toEqual(fromProxy);
  });

  it("loggt den Fehler eines Settings-Listeners in beiden als warn-Zeile", async () => {
    const line = 'level=warn msg="server addon settings listener failed" addon=srv error=kaputt';
    await startInProxy(ADDON);
    await startInHarness(ADDON);
    proxy.proxy.serverAddons.settingsChanged("srv", { a: true });
    harness.setSettings({ a: true });
    expect(proxy.logs).toContain(line);
    expect(harness.logs).toContain(line);
  });
});
