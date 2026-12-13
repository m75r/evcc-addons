// Prüft das gebaute .deb in Debian-Containern (Metadaten, Inhalt, Installation mit Server-Addon, Purge,
// Shellcheck) und den Inhalt des SDK-Tarballs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const VERSION = (
  JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { version: string }
).version;
const DEB = `evcc-addons_${VERSION}_all.deb`;
const SDK_TGZ = resolve(ROOT, "dist", `evcc-addons-sdk-${VERSION}.tgz`);
const FIXTURES = resolve(ROOT, "e2e/.build");
const SCRIPTS = ["preinstall.sh", "postinstall.sh", "preremove.sh", "postremove.sh"];

/** Führt ein Shell-Skript in einem Container mit dist/ unter /pkg und e2e/.build unter /fixtures aus */
function inContainer(image: string, script: string): string {
  const mounts = ["-v", `${resolve(ROOT, "dist")}:/pkg:ro`, "-v", `${FIXTURES}:/fixtures:ro`];
  try {
    return execFileSync("docker", ["run", "--rm", ...mounts, image, "sh", "-c", script], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    const { stdout, stderr } = err as { stdout?: string; stderr?: string };
    throw new Error(`Container ${image} fehlgeschlagen:\n${stdout ?? ""}\n${stderr ?? ""}`, {
      cause: err,
    });
  }
}

describe("Paket-Metadaten", () => {
  it("hat Name, Architektur und Abhängigkeit", () => {
    const fields = inContainer(
      "debian:bookworm-slim",
      `dpkg-deb -f /pkg/${DEB} Package Architecture Depends Version`,
    );
    expect(fields).toContain("Package: evcc-addons");
    expect(fields).toContain("Architecture: all");
    expect(fields).toContain("Depends: nodejs (>= 22)");
    expect(fields).toContain(`Version: ${VERSION}`);
  });

  it("enthält Server, Updater, Loader, Units, Konfiguration und Lizenzen, aber keine Addons", () => {
    const listing = inContainer("debian:bookworm-slim", `dpkg-deb -c /pkg/${DEB}`);
    for (const path of [
      "./opt/evcc-addons/server.mjs",
      "./opt/evcc-addons/updater.mjs",
      "./opt/evcc-addons/public/loader.js",
      "./usr/lib/systemd/system/evcc-addons.service",
      "./usr/lib/systemd/system/evcc-addons-update.service",
      "./usr/lib/systemd/system/evcc-addons-update.path",
      "./etc/evcc-addons/config.json",
      "./usr/share/doc/evcc-addons/LICENSE",
      "./usr/share/doc/evcc-addons/THIRD_PARTY_NOTICES.md",
    ]) {
      expect(listing).toContain(path);
    }
    expect(listing).not.toMatch(/\.zip|opt\/evcc-addons\/addons/);
  });

  it("führt die Konfiguration als Conffile", () => {
    const conffiles = inContainer("debian:bookworm-slim", `dpkg-deb -I /pkg/${DEB} conffiles`);
    expect(conffiles.trim()).toBe("/etc/evcc-addons/config.json");
  });
});

describe("Installation (node:22-bookworm-slim)", () => {
  // Fixture mit Server-Teil, gebaut mit dem CLI aus dem SDK
  beforeAll(() => {
    const cli = resolve(ROOT, "packages/sdk/bin/evcc-addon.mjs");
    const fixture = resolve(ROOT, "e2e/fixtures/addons/server-addon");
    execFileSync(process.execPath, [cli, "build", fixture, "--out", FIXTURES, "--legal-dir", ROOT]);
  });

  it("installiert, lädt ein Server-Addon als Dienst-User und wird per purge entfernt", () => {
    const output = inContainer("node:22-bookworm-slim", SMOKE_TEST);
    expect(output).toContain("user=evcc-addons");
    expect(output).toContain("owner=evcc-addons");
    expect(output).toContain("requestdir=root:evcc-addons 1730");
    expect(output).toContain("watch=PathExists=/var/lib/evcc-addons-update/request/request.json");
    expect(output).toContain('health={"status":"ok","version":"' + VERSION + '"}');
    expect(output).toContain("loader=200");
    expect(output).toContain("addons=server-addon");
    expect(output).toContain("echo=200");
    expect(output).toContain("purged=yes");
  });
});

describe("systemd-Units (node:22-bookworm-slim)", () => {
  it("bestehen systemd-analyze verify", () => {
    const units = ["evcc-addons.service", "evcc-addons-update.service", "evcc-addons-update.path"];
    const output = inContainer("node:22-bookworm-slim", VERIFY_UNITS(units));
    expect(output).toContain("verify=0");
  });
});

/** systemd nur für systemd-analyze; /usr/bin/node wie beim nodejs-Paket */
const VERIFY_UNITS = (units: string[]) => `
set -e
apt-get update > /dev/null
apt-get install -y --no-install-recommends systemd > /dev/null 2>&1
ln -sf /usr/local/bin/node /usr/bin/node
dpkg -i --force-depends /pkg/${DEB} > /dev/null
set +e
systemd-analyze verify ${units.map((unit) => `/usr/lib/systemd/system/${unit}`).join(" ")} 2>&1
echo "verify=$?"
`;

describe("SDK-Tarball", () => {
  it("enthält CLI, Typen, Test-Helfer und runtime/ dieser Version", () => {
    const listing = execFileSync("tar", ["-tzf", SDK_TGZ], { encoding: "utf8" });
    for (const path of [
      "package/bin/evcc-addon.mjs",
      "package/bin/legal.mjs",
      "package/runtime/server.mjs",
      "package/runtime/public/loader.js",
      "package/dist/index.d.ts",
      "package/dist/server.d.ts",
      "package/dist/testing/harness.js",
      "package/dist/testing/playwright.js",
      "package/testing/compose.yml",
      "package/LICENSE",
      "package/THIRD_PARTY_NOTICES.md",
    ]) {
      expect(listing).toContain(path);
    }
    expect(listing).not.toMatch(/package\/src\//);
  });
});

describe("Maintainer-Skripte", () => {
  it("bestehen shellcheck", () => {
    const args = [
      "run",
      "--rm",
      "-v",
      `${resolve(ROOT, "packaging/scripts")}:/mnt:ro`,
      "koalaman/shellcheck:stable",
    ];
    expect(() =>
      execFileSync("docker", [...args, ...SCRIPTS.map((s) => `/mnt/${s}`)], { stdio: "pipe" }),
    ).not.toThrow();
  });
});

const SMOKE_TEST = `
set -e
dpkg -i --force-depends /pkg/${DEB}
echo "user=$(getent passwd evcc-addons | cut -d: -f1)"
echo "owner=$(stat -c %U /var/lib/evcc-addons)"
echo "requestdir=$(stat -c '%U:%G %a' /var/lib/evcc-addons-update/request)"
echo "watch=$(grep '^PathExists=' /usr/lib/systemd/system/evcc-addons-update.path)"
su -s /bin/sh evcc-addons -c "node /opt/evcc-addons/server.mjs install --config /etc/evcc-addons/config.json /fixtures/server-addon-0.1.0.zip"
su -s /bin/sh evcc-addons -c "exec node /opt/evcc-addons/server.mjs --config /etc/evcc-addons/config.json" > /tmp/proxy.log 2>&1 &
PROXY=$!
node -e '
  const get = (p) => fetch("http://127.0.0.1" + p);
  const wait = async () => {
    for (let i = 0; i < 50; i++) {
      try { return await get("/addons-api/health"); } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    throw new Error("Proxy startet nicht");
  };
  (async () => {
    const health = await wait();
    console.log("health=" + JSON.stringify(await health.json()));
    console.log("loader=" + (await get("/addons-static/_core/loader.js")).status);
    const addons = await (await get("/addons-api/addons")).json();
    console.log("addons=" + addons.map((a) => a.id).join(","));
    console.log("echo=" + (await get("/addons-api/ext/server-addon/echo")).status);
  })().catch((err) => { console.error(err); process.exit(1); });
'
kill $PROXY
sleep 1
dpkg --purge evcc-addons
if [ -e /var/lib/evcc-addons ] || [ -e /var/lib/evcc-addons-update ]; then echo "purged=no"; else echo "purged=yes"; fi
`;
