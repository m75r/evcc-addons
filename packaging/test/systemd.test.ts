// Units unter echtem systemd (PID 1 in einem privilegierten Container): Upgrade 2.2.4 → 9.9.0 über die alte
// Path-Unit (Migration des Anforderungsverzeichnisses), gehärteter Proxy (Port 80, Server-Teil, Login gegen
// evcc), dann Update 9.9.0 → 9.9.1 über den Proxy und den gehärteten Updater. 9.9.0 und 9.9.1 sind das
// aktuelle Paket mit geänderter Version. Ein Fake-Server (fake-release.mjs) spielt GitHub und evcc.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUILD_TIMEOUT_MS,
  LEGACY_DIR,
  MIGRATION_VERSION,
  ROOT,
  VERSION,
  buildLegacyDeb,
  legacyDebName,
} from "./legacy.js";

const IMAGE = "evcc-addons-systemd-test";
const FIXTURES = resolve(ROOT, "e2e/.build");
/**
 * Grenzwerte von `systemd-analyze security --threshold` in Zehnteln der Exposure (0–100): gemessen 1.9 bzw.
 * 6.8, vor der Härtung 6.2 bzw. 9.4
 */
const THRESHOLD = { proxy: 20, updater: 70 };

let container = "";

function docker(args: string[], timeout = 600_000): string {
  try {
    return execFileSync("docker", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 16 * 1024 * 1024,
      timeout,
    });
  } catch (err) {
    const { stdout, stderr } = err as { stdout?: string; stderr?: string };
    throw new Error(`docker ${args[0]} fehlgeschlagen:\n${stdout ?? ""}\n${stderr ?? ""}`, {
      cause: err,
    });
  }
}

/** Startet das Image mit systemd als PID 1 und den Paketen unter /pkg, /legacy, /test, /fixtures */
function startContainer(): string {
  docker(["build", "-q", "-t", IMAGE, resolve(ROOT, "packaging/test/systemd")]);
  const mounts = [
    ["-v", `${resolve(ROOT, "dist")}:/pkg:ro`],
    ["-v", `${LEGACY_DIR}:/legacy:ro`],
    ["-v", `${resolve(ROOT, "packaging/test")}:/test:ro`],
    ["-v", `${FIXTURES}:/fixtures:ro`],
  ].flat();
  const flags = ["--privileged", "--cgroupns=private", "--tmpfs", "/run", "--tmpfs", "/run/lock"];
  return docker(["run", "-d", ...flags, ...mounts, IMAGE]).trim();
}

/** Zeilen `<schlüssel>=<wert>` als Objekt (spätere Zeilen überschreiben frühere) */
function parseOutput(output: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of output.split("\n")) {
    const match = /^([\w.]+)=(.*)$/.exec(line);
    if (match) result[match[1]] = match[2];
  }
  return result;
}

const SCRIPT = `
set -e
CONFIG=/etc/evcc-addons/config.json
OLD_REQ=/var/lib/evcc-addons/update/request.json
REL=/srv/release

# Direkt nach docker run ist der Bus von systemd noch nicht erreichbar
STATE=none
for i in $(seq 1 100); do
  STATE=$(systemctl is-system-running --wait 2>/dev/null || true)
  case "$STATE" in running|degraded) break ;; esac
  sleep 0.2
done
echo "boot=$STATE"

# Fake für GitHub (Release, Downloads) und evcc (/api/auth/status) als eigene Unit
mkdir -p $REL
systemd-run --unit=fake-release --quiet /usr/bin/node /test/fake-release.mjs 8080 $REL/release.json $REL
for i in $(seq 1 50); do
  node -e 'fetch("http://127.0.0.1:8080/health").then(() => process.exit(0), () => process.exit(1))' && break
  sleep 0.2
done

# Aktuelles Paket als Version $1 nach $REL, Release $1 mit Prüfsumme
release() {
  rm -rf /tmp/re && dpkg-deb -R /pkg/evcc-addons_${VERSION}_all.deb /tmp/re
  sed -i "s/^Version: .*/Version: $1/" /tmp/re/DEBIAN/control
  dpkg-deb -b /tmp/re $REL/evcc-addons_$1_all.deb > /dev/null
  SHA=$(sha256sum $REL/evcc-addons_$1_all.deb | cut -d' ' -f1)
  printf '{"tag_name":"v%s","published_at":"2026-12-13T10:00:00Z","html_url":"http://127.0.0.1:8080/notes","assets":[{"name":"evcc-addons_%s_all.deb","browser_download_url":"http://127.0.0.1:8080/download/evcc-addons_%s_all.deb","digest":"sha256:%s"}]}' "$1" "$1" "$1" "$SHA" > $REL/release.json
}

# Wartet bis status.json den Zustand done/failed für id $1 meldet (höchstens 5 min)
wait_status() {
  for i in $(seq 1 300); do
    node -e '
      const s = JSON.parse(require("fs").readFileSync("/var/lib/evcc-addons-update/status.json", "utf8"));
      process.exit(s.id === process.argv[1] && ["done", "failed"].includes(s.state) ? 0 : 1);
    ' "$1" 2>/dev/null && break
    sleep 1
  done
  cat /var/lib/evcc-addons-update/status.json 2>/dev/null || echo none
}

wait_health() {
  for i in $(seq 1 100); do
    node -e 'fetch("http://127.0.0.1/addons-api/health").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))' && return 0
    sleep 0.2
  done
  return 1
}

# 1) Version ${MIGRATION_VERSION} mit altem Anforderungsort, Konfiguration auf die Fakes
dpkg -i /legacy/${legacyDebName(MIGRATION_VERSION)} > /dev/null
node -e '
  const fs = require("fs");
  const config = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  config.evccUrl = "http://127.0.0.1:8080";
  config.releaseUrl = "http://127.0.0.1:8080/releases/latest";
  fs.writeFileSync(process.argv[1], JSON.stringify(config, null, 2) + "\\n");
' $CONFIG
systemctl restart evcc-addons.service
echo "old.active=$(systemctl is-active evcc-addons.service)"

# 2) Upgrade über die alte Path-Unit und den alten Updater
release 9.9.0
su -s /bin/sh evcc-addons -c "printf '{\\"id\\":\\"aaaa0001\\",\\"version\\":\\"9.9.0\\"}' > $OLD_REQ"
echo "migrate.status=$(wait_status aaaa0001 | tr -d '\\n')"
echo "migrate.version=$(dpkg-query -W -f='\${Version}' evcc-addons)"
echo "migrate.requestdir=$(stat -c '%U:%G %a' /var/lib/evcc-addons-update/request)"
if [ -e /var/lib/evcc-addons/update ]; then echo "migrate.olddir=yes"; else echo "migrate.olddir=no"; fi
echo "migrate.watch=$(systemctl show -p Paths evcc-addons-update.path | tr -d '\\n')"

# 3) Gehärteter Proxy: Port 80, Server-Teil, Login gegen evcc
wait_health && echo "proxy.health=ok" || echo "proxy.health=down"
echo "proxy.active=$(systemctl is-active evcc-addons.service)"
su -s /bin/sh evcc-addons -c "node /opt/evcc-addons/server.mjs install --config $CONFIG /fixtures/server-addon-0.1.0.zip" > /dev/null
systemctl restart evcc-addons.service
wait_health
node -e '
  const get = (p, init) => fetch("http://127.0.0.1" + p, init);
  (async () => {
    console.log("proxy.echo=" + (await get("/addons-api/ext/server-addon/echo")).status);
    const session = await (await get("/addons-api/session")).json();
    console.log("proxy.canManage=" + session.canManage);
  })().catch((err) => { console.error(err); process.exit(1); });
'

# 4) Update über den Proxy (schreibt request/request.json) und den gehärteten Updater
release 9.9.1
node -e '
  const headers = { origin: "http://127.0.0.1", "content-type": "application/json" };
  (async () => {
    const info = await (await fetch("http://127.0.0.1/addons-api/platform?refresh=1", { headers })).json();
    console.log("update.canInstall=" + info.canInstall);
    const res = await fetch("http://127.0.0.1/addons-api/platform/update", {
      method: "POST", headers, body: JSON.stringify({ version: "9.9.1" }),
    });
    const body = await res.json();
    console.log("update.post=" + res.status);
    console.log("update.id=" + (body.id ?? JSON.stringify(body)));
  })().catch((err) => { console.error(err); process.exit(1); });
' > /tmp/post.out
cat /tmp/post.out
ID=$(sed -n 's/^update.id=//p' /tmp/post.out)
echo "update.status=$(wait_status $ID | tr -d '\\n')"
echo "update.version=$(dpkg-query -W -f='\${Version}' evcc-addons)"
echo "update.requestdir=$(stat -c '%U:%G %a' /var/lib/evcc-addons-update/request)"
echo "update.statusdir=$(stat -c '%U:%G %a' /var/lib/evcc-addons-update)"
wait_health && echo "update.health=ok" || echo "update.health=down"
echo "update.log=$(journalctl -u evcc-addons-update --no-pager -o cat | tail -n 20 | tr '\\n' ' ')"
echo "proxy.log=$(journalctl -u evcc-addons --no-pager -o cat | grep -iE 'seccomp|EPERM|error' | tail -n 5 | tr '\\n' ' ')"

# 5) Bewertung der Härtung
set +e
systemd-analyze security --offline=true --threshold=${THRESHOLD.proxy} /usr/lib/systemd/system/evcc-addons.service > /tmp/sec-proxy 2>&1
echo "security.proxy=$?"
systemd-analyze security --offline=true --threshold=${THRESHOLD.updater} /usr/lib/systemd/system/evcc-addons-update.service > /tmp/sec-updater 2>&1
echo "security.updater=$?"
echo "security.proxyLevel=$(tail -n 1 /tmp/sec-proxy)"
echo "security.updaterLevel=$(tail -n 1 /tmp/sec-updater)"
`;

describe(`Units unter systemd: ${MIGRATION_VERSION} → 9.9.0 → 9.9.1`, () => {
  let result: Record<string, string>;

  beforeAll(() => {
    buildLegacyDeb(MIGRATION_VERSION);
    const cli = resolve(ROOT, "packages/sdk/bin/evcc-addon.mjs");
    const fixture = resolve(ROOT, "e2e/fixtures/addons/server-addon");
    execFileSync(process.execPath, [cli, "build", fixture, "--out", FIXTURES, "--legal-dir", ROOT]);
    container = startContainer();
    result = parseOutput(docker(["exec", container, "sh", "-c", SCRIPT]));
  }, BUILD_TIMEOUT_MS);

  afterAll(() => {
    if (container) docker(["rm", "-f", container]);
  });

  it("bootet systemd und startet den alten Proxy", () => {
    expect(result.boot).toMatch(/^(running|degraded)$/);
    expect(result["old.active"]).toBe("active");
  });

  it("migriert über die alte Path-Unit auf das root-eigene Anforderungsverzeichnis", () => {
    expect(JSON.parse(result["migrate.status"])).toMatchObject({ id: "aaaa0001", state: "done" });
    expect(result["migrate.version"]).toBe("9.9.0");
    expect(result["migrate.requestdir"]).toBe("root:evcc-addons 1730");
    expect(result["migrate.olddir"]).toBe("no");
    expect(result["migrate.watch"]).toContain("/var/lib/evcc-addons-update/request/request.json");
  });

  it("betreibt den gehärteten Proxy mit Port 80, Server-Teil und Login gegen evcc", () => {
    expect(result["proxy.health"]).toBe("ok");
    expect(result["proxy.active"]).toBe("active");
    expect(result["proxy.echo"]).toBe("200");
    expect(result["proxy.canManage"]).toBe("true");
  });

  it("installiert ein Update über Proxy, Path-Unit und gehärteten Updater", () => {
    expect(result["update.canInstall"]).toBe("true");
    expect(result["update.post"]).toBe("202");
    expect(JSON.parse(result["update.status"])).toMatchObject({ state: "done", version: "9.9.1" });
    expect(result["update.version"]).toBe("9.9.1");
    expect(result["update.requestdir"]).toBe("root:evcc-addons 1730");
    expect(result["update.statusdir"]).toBe("root:root 755");
    expect(result["update.health"]).toBe("ok");
    expect(result["proxy.log"]).not.toMatch(/seccomp|EPERM/i);
  });

  it("hält die Grenzwerte von systemd-analyze security ein", () => {
    expect(result["security.proxy"], result["security.proxyLevel"]).toBe("0");
    expect(result["security.updater"], result["security.updaterLevel"]).toBe("0");
  });
});
