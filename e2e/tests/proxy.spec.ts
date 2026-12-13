import { chromium, expect, test } from "@playwright/test";
import { resetAddons } from "../helpers/addons.js";
import { loadpointMode, openEvcc, PROXY_PORT } from "../helpers/evcc.js";

test.beforeEach(() => resetAddons());

test("evcc lädt über den Proxy mit Live-Daten", async ({ page }) => {
  await openEvcc(page);
  await expect(page.getByText("Carport").first()).toBeVisible();
});

test("die Startseite enthält den Loader-Tag", async ({ request }) => {
  const res = await request.get("/", { headers: { "accept-encoding": "gzip" } });
  expect(res.ok()).toBe(true);
  expect(await res.text()).toMatch(
    /<script type="module" src="\.\/addons-static\/_core\/loader\.js\?v=[^"]+"><\/script>\s*<\/head>/,
  );
});

test("speichert Änderungen auch ohne localhost (kein Sec-Fetch-Site)", async ({ request }) => {
  // Eigener Browser: unter evcc.test sendet Chromium über HTTP kein Sec-Fetch-Site,
  // evcc prüft dann Origin gegen Host (wie im LAN unter http://evcc.local)
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP evcc.test 127.0.0.1"],
  });
  try {
    expect(await loadpointMode(request)).toBe("now");
    const page = await browser.newPage();
    await page.goto(`http://evcc.test:${PROXY_PORT}/`);
    const status = await page.evaluate(
      async () => (await fetch("api/loadpoints/1/mode/pv", { method: "POST" })).status,
    );
    expect(status).toBe(200);
    // Neuere evcc-Versionen führen pv als "smart", deshalb nur „nicht mehr now“ prüfen
    await expect.poll(() => loadpointMode(request)).not.toBe("now");
  } finally {
    await browser.close();
    // Rücksetzen als weiche Prüfung, damit ein Fehler hier den eigentlichen Fehler nicht verdeckt
    const reset = await request.post("/api/loadpoints/1/mode/now");
    expect.soft(reset.ok(), "Modus zurücksetzen").toBe(true);
  }
});
