import { describe, expect, it } from "vitest";
import { originMatches, originMismatchMessage } from "../../src/internal/origin.js";

describe("originMatches", () => {
  it("lässt Anfragen ohne Origin zu (z. B. curl, evcc)", () => {
    expect(originMatches({ host: "pi:7080" })).toBe(true);
  });

  it("akzeptiert die eigene Origin mit Port", () => {
    expect(originMatches({ origin: "http://pi:7080", host: "pi:7080" })).toBe(true);
  });

  it("lehnt fremde Hosts und fremde Ports ab", () => {
    expect(originMatches({ origin: "http://evil.example", host: "pi:7080" })).toBe(false);
    expect(originMatches({ origin: "http://pi:8080", host: "pi:7080" })).toBe(false);
  });

  it("lehnt null und ungültige Origins ab", () => {
    expect(originMatches({ origin: "null", host: "pi:7080" })).toBe(false);
    expect(originMatches({ origin: "kein url", host: "pi:7080" })).toBe(false);
  });

  it("lehnt eine Origin ohne Host-Header ab", () => {
    expect(originMatches({ origin: "http://pi:7080" })).toBe(false);
  });
});

describe("originMismatchMessage", () => {
  it("nennt Origin und Host", () => {
    expect(originMismatchMessage({ origin: "http://evil.example", host: "pi:7080" })).toBe(
      "Origin http://evil.example passt nicht zu pi:7080",
    );
  });
});
