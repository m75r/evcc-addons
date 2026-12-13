// Vertrag mit evcc: Jeder Anker, an dem der Loader andockt, existiert im echten evcc (Liste in
// CLAUDE.md § Konventionen). Die Selektoren stehen absichtlich als Literale hier, damit der Test
// unabhängig vom Loader-Code bleibt; Gegenstück ist packages/loader/src/dom/anchors.ts.
import { expect, test } from "@playwright/test";
import { resetAddons } from "../helpers/addons.js";
import { openEvcc, openMoreMenu } from "../helpers/evcc.js";

const TAB_BAR = '[data-testid="bottom-tab-bar"]';

test.beforeEach(async ({ page }) => {
  resetAddons();
  await openEvcc(page);
});

test("Menü: Tab-Leiste, „Mehr“ und „Konfiguration“ als Vorlage", async ({ page }) => {
  await expect(
    page.locator(`${TAB_BAR} [data-testid="tab-more"]`),
    "[data-testid=tab-more] in der Tab-Leiste fehlt in evcc",
  ).toHaveCount(1);
  await openMoreMenu(page);
  await expect(
    page.locator('[data-testid="tab-more"] .more-menu a.dropdown-item[href="#/config"]'),
    "a.dropdown-item[href='#/config'] im Menü „Mehr“ fehlt in evcc",
  ).toHaveCount(1);
  await expect(page.getByTestId("addons-more-item")).toBeVisible();
  await expect(
    page.getByTestId("addons-more-item"),
    "„Addons“ nutzt den Fallback statt der evcc-Vorlage",
  ).not.toHaveClass(/evcc-addons-fallback/);
});

test("Tabs: a.tab-item mit .tab-content, .tab-icon, .tab-label und data-v-*", async ({ page }) => {
  const tab = page.locator(`${TAB_BAR} a.tab-item`).first();
  await expect(tab, "a.tab-item fehlt in evcc").toBeVisible();
  await expect(tab.locator(".tab-content"), ".tab-content fehlt in evcc").toHaveCount(1);
  await expect(tab.locator(".tab-content .tab-icon"), ".tab-icon fehlt in evcc").toHaveCount(1);
  await expect(tab.locator(".tab-content .tab-label"), ".tab-label fehlt in evcc").toHaveCount(1);
  const scoped = await tab.evaluate((el) =>
    Array.from(el.attributes).some((attr) => attr.name.startsWith("data-v-")),
  );
  expect(scoped, "data-v-* an a.tab-item fehlt in evcc").toBe(true);
  await expect(page.getByTestId("addon-tab-test-addon-0")).toBeVisible();
  await expect(
    page.getByTestId("addon-tab-test-addon-0"),
    "Addon-Tab nutzt fallbackTab statt der evcc-Vorlage",
  ).not.toHaveClass(/evcc-addons-fallback-tab/);
});

test("Seite: #app > .app und Container direkt nach #app", async ({ page }) => {
  await expect(page.locator("#app > .app"), "#app > .app fehlt in evcc").toHaveCount(1);
  await expect
    .poll(
      () => page.evaluate(() => document.querySelector("#app")?.nextElementSibling?.id ?? null),
      { message: "#evcc-addons-page steht nicht direkt nach #app" },
    )
    .toBe("evcc-addons-page");
});

test("Navigation: window.app.$router mit push und afterEach", async ({ page }) => {
  const router = await page.evaluate(() => {
    const app = (window as unknown as { app?: { $router?: Record<string, unknown> } }).app;
    return {
      push: typeof app?.$router?.push,
      afterEach: typeof app?.$router?.afterEach,
    };
  });
  expect(router.push, "window.app.$router.push fehlt in evcc").toBe("function");
  expect(router.afterEach, "window.app.$router.afterEach fehlt in evcc").toBe("function");
});

test("Umgebung: <html lang> und html.dark", async ({ page }) => {
  const lang = await page.evaluate(() => document.documentElement.lang);
  expect(lang, "<html lang> folgt nicht der Locale de-DE").toMatch(/^de/);
  const html = page.locator("html");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html, "html.dark fehlt im dunklen Theme").toHaveClass(/(^|\s)dark(\s|$)/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html, "html.dark bleibt im hellen Theme").not.toHaveClass(/(^|\s)dark(\s|$)/);
});
