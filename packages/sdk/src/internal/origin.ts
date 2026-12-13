// Abgleich der Origin einer Anfrage mit ihrem Host (Schutz vor Anfragen fremder Seiten), für Proxy und Harness

/** Teilmenge der Request-Header, die die Prüfung braucht */
export interface OriginHeaders {
  origin?: string;
  host?: string;
}

/** Ohne Origin-Header true; sonst muss der Host der Origin zum Host der Anfrage passen ("null" passt nie) */
export function originMatches(headers: OriginHeaders): boolean {
  if (headers.origin === undefined) return true;
  return hostOf(headers.origin) === headers.host;
}

/** Meldung zum Fehlercode `origin-mismatch` */
export function originMismatchMessage(headers: OriginHeaders): string {
  return `Origin ${headers.origin} passt nicht zu ${headers.host}`;
}

/** Host einer Origin; ungültige Werte (z. B. "null") ergeben null und damit keine Übereinstimmung */
function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}
