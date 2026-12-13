import { describe, expect, it } from "vitest";
import { HttpError } from "../../src/internal/errors.js";
import { isSafeRelativePath, parseManifest } from "../../src/internal/manifest.js";

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    id: "hello",
    name: { de: "Hallo Welt", en: "Hello World" },
    version: "0.1.0",
    apiVersion: 1,
    entry: "index.js",
    ...overrides,
  };
}

/** Code eines `HttpError` mit Status 400, sonst "other"; undefined ohne Fehler */
function codeOf(raw: unknown): string | undefined {
  try {
    parseManifest(raw);
    return undefined;
  } catch (err) {
    return err instanceof HttpError && err.status === 400 ? err.code : "other";
  }
}

describe("parseManifest", () => {
  it("akzeptiert ein gültiges Manifest", () => {
    expect(parseManifest(manifest({ description: "Beispiel", extra: 1 }))).toEqual({
      id: "hello",
      name: { de: "Hallo Welt", en: "Hello World" },
      version: "0.1.0",
      description: "Beispiel",
      apiVersion: 1,
      entry: "index.js",
    });
  });

  it.each(["_core", "A", "a", "a".repeat(41), "1abc", "ab_c", "ab/c"])(
    "lehnt die id %s ab",
    (id) => {
      expect(codeOf(manifest({ id }))).toBe("id-invalid");
    },
  );

  it("akzeptiert ids mit Bindestrich und Ziffern", () => {
    expect(codeOf(manifest({ id: "my-addon2" }))).toBeUndefined();
    expect(codeOf(manifest({ id: "a".repeat(40) }))).toBeUndefined();
  });

  it.each(["1.0", "v1.0.0", "1.0.0.0", "1.0.0-"])("lehnt die Version %s ab", (version) => {
    expect(codeOf(manifest({ version }))).toBe("version-invalid");
  });

  it("akzeptiert Vorabversionen", () => {
    expect(codeOf(manifest({ version: "1.0.0-beta.1" }))).toBeUndefined();
  });

  it("akzeptiert apiVersion 1 und 2", () => {
    expect(codeOf(manifest({ apiVersion: 1 }))).toBeUndefined();
    expect(codeOf(manifest({ apiVersion: 2 }))).toBeUndefined();
  });

  it("lehnt apiVersion 3 ab", () => {
    expect(codeOf(manifest({ apiVersion: 3 }))).toBe("api-version-unsupported");
  });

  it("übernimmt server bei apiVersion 2", () => {
    const parsed = parseManifest(manifest({ apiVersion: 2, server: "./server.mjs" }));
    expect(parsed.server).toBe("server.mjs");
  });

  it("lehnt server bei apiVersion 1 ab", () => {
    expect(codeOf(manifest({ server: "server.mjs" }))).toBe("manifest-invalid");
    expect(() => parseManifest(manifest({ server: "server.mjs" }))).toThrow(
      /server erfordert apiVersion 2/,
    );
  });

  it.each(["../server.mjs", "/server.mjs", "server.js", 3])("lehnt server %s ab", (server) => {
    expect(codeOf(manifest({ apiVersion: 2, server }))).toBe("manifest-invalid");
  });

  it.each([
    ["kein Objekt", "text"],
    ["id fehlt", manifest({ id: undefined })],
    ["name fehlt", manifest({ name: undefined })],
    ["name leer", manifest({ name: {} })],
    ["entry kein js", manifest({ entry: "index.ts" })],
    ["entry absolut", manifest({ entry: "/index.js" })],
    ["entry mit ..", manifest({ entry: "../index.js" })],
    ["apiVersion als Text", manifest({ apiVersion: "1" })],
    ["description leer", manifest({ description: "" })],
  ])("meldet manifest-invalid: %s", (_label, raw) => {
    expect(codeOf(raw)).toBe("manifest-invalid");
  });

  it("nennt das fehlerhafte Feld", () => {
    expect(() => parseManifest(manifest({ entry: 3 }))).toThrow(/entry/);
    expect(() => parseManifest(manifest({ entry: 3 }))).toThrow(
      expect.objectContaining({ details: { field: "entry" } }),
    );
  });

  it("übernimmt ein Schema für settings, ohne settings fehlt das Feld", () => {
    const settings = [{ key: "showPv", type: "boolean", label: "PV", default: true }];
    expect(parseManifest(manifest({ settings })).settings).toEqual(settings);
    expect(parseManifest(manifest())).not.toHaveProperty("settings");
    expect(codeOf(manifest({ settings: {} }))).toBe("manifest-invalid");
  });
});

describe("isSafeRelativePath", () => {
  it.each(["index.js", "dist/index.js", "./a.mjs"])("akzeptiert %s", (path) => {
    expect(isSafeRelativePath(path)).toBe(true);
  });

  it.each(["", "/abs.js", "../x.js", "a/../b.js", "a\\b.js", "C:x.js", "__proto__/x.js"])(
    "lehnt %s ab",
    (path) => {
      expect(isSafeRelativePath(path)).toBe(false);
    },
  );
});
