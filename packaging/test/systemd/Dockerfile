# Debian mit systemd als PID 1 für packaging/test/systemd.test.ts (Units unter echtem systemd).
# Node liegt im Image unter /usr/local; ein Dummy-Paket nodejs erfüllt die Abhängigkeit des Pakets.
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends systemd systemd-sysv dbus \
  && ln -sf /usr/local/bin/node /usr/bin/node \
  && mkdir -p /tmp/nodejs/DEBIAN \
  && printf 'Package: nodejs\nVersion: 22.0.0\nArchitecture: all\nMaintainer: Test <test@example.com>\nDescription: Dummy\n' > /tmp/nodejs/DEBIAN/control \
  && dpkg-deb --build /tmp/nodejs /tmp/nodejs.deb > /dev/null \
  && dpkg -i /tmp/nodejs.deb \
  && rm -rf /tmp/nodejs /tmp/nodejs.deb

STOPSIGNAL SIGRTMIN+3
CMD ["/lib/systemd/systemd"]
