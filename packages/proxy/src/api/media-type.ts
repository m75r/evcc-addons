// Prüfung des Content-Types eingehender Anfragen
import type { IncomingMessage } from "node:http";
import { AddonError } from "../addons/errors.js";

/** Medientyp ohne Parameter, klein geschrieben; leer ohne Header */
function mediaTypeOf(req: Pick<IncomingMessage, "headers">): string {
  return String(req.headers["content-type"] ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}

/** Wirft `unsupported-media-type` (415), wenn der Content-Type keiner der erlaubten ist */
export function requireMediaType(
  req: Pick<IncomingMessage, "headers">,
  allowed: readonly string[],
  message: string,
): void {
  if (!allowed.includes(mediaTypeOf(req))) throw new AddonError("unsupported-media-type", message);
}
