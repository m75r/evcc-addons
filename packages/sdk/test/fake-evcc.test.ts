import { afterEach, describe, expect, it } from "vitest";
import { startFakeEvcc, type FakeEvcc } from "../src/testing/fake-evcc.js";

let evcc: FakeEvcc;

afterEach(() => evcc.stop());

describe("startFakeEvcc", () => {
  it("antwortet bei kaputtem Login-Body mit 500 und läuft weiter", async () => {
    evcc = await startFakeEvcc();
    const login = await fetch(`${evcc.url}/api/auth/login`, { method: "POST", body: "{" });
    expect(login.status).toBe(500);
    expect(await login.text()).toMatch(/JSON/);
    const state = await fetch(`${evcc.url}/api/state`);
    expect(state.status).toBe(200);
  });
});
