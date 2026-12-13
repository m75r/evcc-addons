import { describe, expect, it } from "vitest";
import {
  HttpError,
  INTERNAL_ERROR_MESSAGE,
  addonFailureMessage,
} from "../../src/internal/errors.js";
import { TestHttpError } from "../../src/testing/harness.js";

describe("500-Meldungen", () => {
  it("nennen keine Ausnahmemeldung, nur den Verweis aufs Log", () => {
    expect(INTERNAL_ERROR_MESSAGE).toBe("Interner Fehler, Details im Log von evcc-addons");
    expect(addonFailureMessage("demo")).toBe(
      "Interner Fehler im Addon demo, Details im Log von evcc-addons",
    );
  });
});

describe("HttpError", () => {
  it("trägt Status, Code, Meldung und Details", () => {
    const err = new HttpError(400, "manifest-invalid", "kaputt", { field: "id" });
    expect(err).toBeInstanceOf(Error);
    expect(err).toMatchObject({ status: 400, code: "manifest-invalid", details: { field: "id" } });
    expect(err.message).toBe("kaputt");
    expect(err.name).toBe("HttpError");
  });

  it("hat ohne Details ein leeres Objekt", () => {
    expect(new HttpError(500, "internal", "x").details).toEqual({});
  });
});

describe("TestHttpError", () => {
  it("ist ein HttpError und behält Name und Konstruktor", () => {
    const err = new TestHttpError(409, "conflict", "belegt");
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 409, code: "conflict", name: "TestHttpError" });
  });
});
