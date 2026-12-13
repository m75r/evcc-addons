import { createServer, request, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { HttpError } from "../../src/internal/errors.js";
import { readJson, sendError } from "../../src/internal/node.js";

let server: Server | undefined;

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

/** Server, der jede Anfrage an `handle` gibt und das Ergebnis bzw. den Fehler als JSON meldet */
async function serve(handle: (req: IncomingMessage) => Promise<unknown>): Promise<string> {
  server = createServer((req, res) => {
    handle(req).then(
      (value) => res.end(JSON.stringify({ value })),
      (err: HttpError) => sendError(res, err.status, err.code, err.message),
    );
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("readJson", () => {
  it("lehnt einen zu großen content-length mit 413 ab, ohne auf den Body zu warten", async () => {
    const url = await serve((req) => readJson(req, 10));
    // Der Body wird nie vollständig gesendet: Eine Antwort kommt nur, wenn readJson nicht liest
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(url, { method: "POST", headers: { "content-length": "1000" } });
      req.on("response", (res) => resolve(res.statusCode ?? 0)).on("error", reject);
      req.write("{");
    });
    expect(status).toBe(413);
  });

  it("liefert JSON und meldet ungültiges JSON als 400 body-invalid", async () => {
    const url = await serve((req) => readJson(req, 100));
    const ok = await fetch(url, { method: "POST", body: '{"a":1}' });
    expect(await ok.json()).toEqual({ value: { a: 1 } });
    const bad = await fetch(url, { method: "POST", body: "{" });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { code: "body-invalid" } });
  });
});

describe("sendError", () => {
  it("schreibt { error: { code, message } } mit no-store", async () => {
    const url = await serve(() => Promise.reject(new HttpError(409, "conflict", "belegt")));
    const res = await fetch(url);
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(await res.json()).toEqual({ error: { code: "conflict", message: "belegt" } });
  });
});
