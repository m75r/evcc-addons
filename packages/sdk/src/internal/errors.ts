// Fehler mit HTTP-Status für Proxy und Harness

/** Fehler mit HTTP-Status und stabilem Code; beantwortet als `{ error: { code, message } }` */
export class HttpError extends Error {
  override name = "HttpError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, string> = {},
  ) {
    super(message);
  }
}

// 500-Antworten nennen keine Ausnahmemeldung: Sie kann Pfade, Geräte-Adressen oder Tokens enthalten
const DETAILS_IN_LOG = "Details im Log von evcc-addons";

/** Meldung einer 500-Antwort der Verwaltung (`/addons-api/*`) bei unbekanntem Fehler */
export const INTERNAL_ERROR_MESSAGE = `Interner Fehler, ${DETAILS_IN_LOG}`;

/** Meldung einer 500-Antwort, wenn ein Handler eines Server-Teils mit unbekanntem Fehler scheitert */
export function addonFailureMessage(id: string): string {
  return `Interner Fehler im Addon ${id}, ${DETAILS_IN_LOG}`;
}
