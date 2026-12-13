// Hilfen für die evcc-Oberfläche in E2E-Tests (aus dem SDK)
import type { APIRequestContext } from "@playwright/test";

export { ADMIN_PASSWORD, openEvcc, openMoreMenu } from "@evcc-addons/sdk/testing/playwright";
export { PROXY_PORT } from "@evcc-addons/sdk/testing/server";

/** Modus des ersten Ladepunkts, direkt aus dem evcc-State */
export async function loadpointMode(request: APIRequestContext): Promise<string> {
  const res = await request.get("/api/state?jq=.loadpoints[0].mode");
  return (await res.json()) as string;
}
