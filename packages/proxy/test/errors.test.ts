import { HttpError } from "@evcc-addons/sdk/internal";
import { describe, expect, it } from "vitest";
import { AddonError } from "../src/addons/errors.js";
import { ServerAddonError } from "../src/addons/server-error.js";

describe("AddonError", () => {
  it("ist ein HttpError mit Status aus dem Code", () => {
    const err = new AddonError("not-found", "fehlt", { id: "x" });
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 404, code: "not-found", details: { id: "x" } });
    expect(err.name).toBe("AddonError");
  });

  it("ergibt für Validierungsfehler 400", () => {
    expect(new AddonError("settings-invalid", "x").status).toBe(400);
  });
});

describe("ServerAddonError", () => {
  it("ist ein HttpError und macht aus einem Status außerhalb 400–599 eine 500", () => {
    expect(new ServerAddonError(700, "x", "y")).toBeInstanceOf(HttpError);
    expect(new ServerAddonError(700, "x", "y").status).toBe(500);
    expect(new ServerAddonError(399, "x", "y").status).toBe(500);
    expect(new ServerAddonError(418, "teapot", "y").status).toBe(418);
  });
});
