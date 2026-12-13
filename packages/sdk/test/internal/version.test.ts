import { describe, expect, it } from "vitest";
import { VERSION_PATTERN, compareVersions } from "../../src/internal/version.js";

describe("compareVersions", () => {
  it.each([
    ["1.10.0", "1.9.0"],
    ["2.0.0", "1.99.99"],
    ["1.0.1", "1.0.0"],
    ["1.0.0", "1.0.0-beta"],
    ["1.0.0-alpha.10", "1.0.0-alpha.2"],
    ["1.0.0-beta", "1.0.0-alpha"],
    ["1.0.0-alpha", "1.0.0-1"],
    ["1.0.0-alpha.1", "1.0.0-alpha"],
    ["1.0.0-rc.1", "1.0.0-beta.11"],
  ])("%s > %s", (newer, older) => {
    expect(compareVersions(newer, older)).toBeGreaterThan(0);
    expect(compareVersions(older, newer)).toBeLessThan(0);
  });

  it.each(["1.2.3", "1.0.0-alpha.1"])("%s ist gleich zu sich selbst", (version) => {
    expect(compareVersions(version, version)).toBe(0);
  });

  it("vergleicht nach semver mit Ergebnis -1, 0 oder 1", () => {
    expect(compareVersions("2.10.0", "2.9.0")).toBe(1);
    expect(compareVersions("2.2.0", "2.2.0")).toBe(0);
    expect(compareVersions("2.2.0-rc.1", "2.2.0")).toBe(-1);
    expect(compareVersions("2.2.0-rc.10", "2.2.0-rc.2")).toBe(1);
  });
});

describe("VERSION_PATTERN", () => {
  it.each(["1.2.3", "2.2.0-rc.1", "0.0.1-alpha-2"])("akzeptiert %s", (version) => {
    expect(VERSION_PATTERN.test(version)).toBe(true);
  });

  it.each(["1.0", "v1.2.3", "1.2.3-", "1.2.3+build"])("lehnt %s ab", (version) => {
    expect(VERSION_PATTERN.test(version)).toBe(false);
  });
});
