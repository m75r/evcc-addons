#!/bin/sh
# Daten- und Anforderungsverzeichnis anlegen, den Dienst (neu) starten und die Path-Unit des Updaters
# aktivieren, sofern systemd läuft
set -e

install -d -o evcc-addons -g evcc-addons -m 0750 /var/lib/evcc-addons
# Status und Anforderung des Root-Updaters. Das oberste Verzeichnis bleibt root:root, sonst ändert systemd
# (StateDirectory=) beim Start des Updaters die Eigentümer rekursiv. In request/ darf der Proxy nur Dateien
# anlegen (Gruppe -wx, Sticky-Bit), das Verzeichnis aber nicht ersetzen. Vor dem Neustart des Dienstes,
# damit ReadWritePaths greift.
install -d -o root -g root -m 0755 /var/lib/evcc-addons-update
install -d -o root -g evcc-addons -m 1730 /var/lib/evcc-addons-update/request
# Anforderungsort bis 2.2.x; der alte Updater hat die Anforderung vor der Installation schon gelöscht
rm -rf /var/lib/evcc-addons/update

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  systemctl enable evcc-addons.service
  if ! systemctl restart evcc-addons.service; then
    echo "evcc-addons konnte nicht gestartet werden, siehe: journalctl -u evcc-addons" >&2
  fi
  # restart, damit eine laufende Path-Unit den Pfad dieser Version überwacht; ein Neustart der Path-Unit
  # beendet einen gerade laufenden Updater nicht
  if ! systemctl enable evcc-addons-update.path || ! systemctl restart evcc-addons-update.path; then
    echo "Updates aus der Oberfläche nicht aktiviert, siehe: journalctl -u evcc-addons-update.path" >&2
  fi
fi
