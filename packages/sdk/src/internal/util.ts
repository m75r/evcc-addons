// Kleine Hilfsfunktionen ohne Abhängigkeiten

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Dekodiert einen Pfadteil; ungültige Kodierung bleibt roh und führt später zu `not-found` */
export function safeDecode(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    return param;
  }
}
