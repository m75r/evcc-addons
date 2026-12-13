import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFakeEvcc, type FakeEvcc } from "@evcc-addons/sdk/testing/fake-evcc";
import { startTestProxy, type TestProxy } from "./helpers.js";
import { addonZip } from "./zip-fixtures.js";

let evcc: FakeEvcc;
let proxy: TestProxy;

beforeEach(async () => {
  evcc = await startFakeEvcc();
  proxy = await startTestProxy(evcc.url);
  await proxy.proxy.store.install(addonZip({ description: "Beispiel" }));
});

afterEach(async () => {
  await proxy.proxy.stop();
  await evcc.stop();
});

const postStatus = (id: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${proxy.url}/addons-api/addons/${id}/status`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("GET /addons-api/addons", () => {
  it("liefert die Liste mit Fehler aus der StatusRegistry", async () => {
    proxy.proxy.status.report("hello", { ok: false, message: "Error: kaputt" });
    const res = await fetch(`${proxy.url}/addons-api/addons`);
    expect(await res.json()).toEqual([
      {
        id: "hello",
        name: { de: "Hallo Welt", en: "Hello World" },
        version: "0.1.0",
        description: "Beispiel",
        entry: "index.js",
        apiVersion: 1,
        hasServer: false,
        hasData: false,
        enabled: true,
        error: "Error: kaputt",
        settings: [],
        settingValues: {},
      },
    ]);
  });

  it("liefert Schema und aufgelöste Werte", async () => {
    const settings = [
      { key: "showPv", type: "boolean", label: "PV", default: true },
      {
        key: "sort",
        type: "select",
        label: "Sortierung",
        default: "a",
        options: [
          { value: "a", label: "A" },
          { value: "b", label: "B" },
        ],
      },
    ];
    await proxy.proxy.store.install(addonZip({ settings }));
    await proxy.proxy.store.setSettings("hello", { sort: "b" });
    const res = await fetch(`${proxy.url}/addons-api/addons`);
    const [addon] = (await res.json()) as Record<string, unknown>[];
    expect(addon).toMatchObject({ settings, settingValues: { showPv: true, sort: "b" } });
  });

  it("antwortet bei unbekanntem Fehler 500 ohne Details und loggt sie", async () => {
    const detail = "state.json nicht lesbar: EACCES /var/lib/evcc-addons/state.json";
    vi.spyOn(proxy.proxy.store, "list").mockRejectedValue(new Error(detail));
    const res = await fetch(`${proxy.url}/addons-api/addons`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: { code: "internal", message: "Interner Fehler, Details im Log von evcc-addons" },
    });
    expect(proxy.logs.join("\n")).toContain("EACCES /var/lib/evcc-addons/state.json");
  });
});

describe("POST /addons-api/addons/<id>/status", () => {
  it("setzt und löscht den Fehler", async () => {
    expect((await postStatus("hello", { ok: false, message: "TypeError: x" })).status).toBe(204);
    expect(proxy.proxy.status.get("hello")).toBe("TypeError: x");
    expect(proxy.logs.join("\n")).toContain('msg="addon failed to start" id=hello');
    expect((await postStatus("hello", { ok: true })).status).toBe(204);
    expect(proxy.proxy.status.get("hello")).toBeNull();
  });

  it("antwortet 404 für unbekannte ids und 400 für ungültige Bodys", async () => {
    expect((await postStatus("unknown", { ok: true })).status).toBe(404);
    expect((await postStatus("hello", { ok: "ja" })).status).toBe(400);
    expect((await postStatus("hello", "{kaputt")).status).toBe(400);
  });

  it("antwortet 413 bei zu großem Body", async () => {
    const res = await postStatus("hello", { ok: false, message: "x".repeat(5000) });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "too-large" } });
  });

  it("antwortet 405 bei falscher Methode", async () => {
    const res = await fetch(`${proxy.url}/addons-api/addons/hello/status`);
    expect(res.status).toBe(405);
  });

  it("nimmt Meldungen der eigenen Origin und ohne Origin an", async () => {
    const own = { origin: proxy.url };
    expect((await postStatus("hello", { ok: false, message: "x" }, own)).status).toBe(204);
    expect((await postStatus("hello", { ok: true })).status).toBe(204);
  });

  it("lehnt fremde Origins mit 403 ab, ohne den Status zu ändern", async () => {
    for (const origin of ["http://evil.example", "null"]) {
      const res = await postStatus("hello", { ok: false, message: "fremd" }, { origin });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "origin-mismatch" } });
    }
    expect(proxy.proxy.status.get("hello")).toBeNull();
  });

  it("verlangt JSON: anderer oder fehlender Content-Type ergibt 415", async () => {
    const url = `${proxy.url}/addons-api/addons/hello/status`;
    const body = JSON.stringify({ ok: false, message: "fremd" });
    const plain = await fetch(url, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body,
    });
    expect(plain.status).toBe(415);
    expect(await plain.json()).toMatchObject({ error: { code: "unsupported-media-type" } });
    const none = await fetch(url, { method: "POST", body: new Uint8Array(Buffer.from(body)) });
    expect(none.status).toBe(415);
    expect(proxy.proxy.status.get("hello")).toBeNull();
  });
});

describe("/addons-static/<id>/*", () => {
  it("liefert Dateien installierter Addons mit nosniff", async () => {
    const res = await fetch(`${proxy.url}/addons-static/hello/index.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toContain("activate");
    const etag = res.headers.get("etag") ?? "";
    const cached = await fetch(`${proxy.url}/addons-static/hello/index.js`, {
      headers: { "if-none-match": etag },
    });
    expect(cached.status).toBe(304);
    expect(cached.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("antwortet 404 für deaktivierte Addons und wieder 200 nach dem Aktivieren", async () => {
    await proxy.proxy.store.setEnabled("hello", false);
    const res = await fetch(`${proxy.url}/addons-static/hello/index.js`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "not-found" } });
    await proxy.proxy.store.setEnabled("hello", true);
    expect((await fetch(`${proxy.url}/addons-static/hello/index.js`)).status).toBe(200);
  });

  it("antwortet 404 für unbekannte Addons und Traversal", async () => {
    expect((await fetch(`${proxy.url}/addons-static/unknown/x.js`)).status).toBe(404);
    expect((await fetch(`${proxy.url}/addons-static/hello/%2e%2e/%2e%2e/state.json`)).status).toBe(
      404,
    );
  });
});
