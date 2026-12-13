import { describe, expect, it } from "vitest";
import { PACKAGE_NAME, debAssetName } from "../../src/internal/deb.js";

describe("debAssetName", () => {
  it("schreibt den Dateinamen wie nfpm, Vorabversionen mit ~", () => {
    expect(PACKAGE_NAME).toBe("evcc-addons");
    expect(debAssetName("2.2.0")).toBe("evcc-addons_2.2.0_all.deb");
    expect(debAssetName("2.2.0-rc.1")).toBe("evcc-addons_2.2.0~rc.1_all.deb");
  });
});
