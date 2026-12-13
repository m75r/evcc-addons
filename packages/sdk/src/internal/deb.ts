// Name des Debian-Pakets und Dateiname des .deb im Release

export const PACKAGE_NAME = "evcc-addons";

/** Debian-Schreibweise wie nfpm (erstes "-" → "~"), z. B. `evcc-addons_2.2.0~rc.1_all.deb` */
export function debAssetName(version: string): string {
  return `${PACKAGE_NAME}_${version.replace("-", "~")}_all.deb`;
}
