// Minimaler Fake-evcc für Integrationstests (HTTP, gzip, WebSocket, Ladepunkte und Verbraucher,
// Origin-Prüfung wie evcc ab 0.320.0)
import { createHash } from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { gzipSync } from "node:zlib";

export const INDEX_HTML =
  '<!doctype html><html lang="de"><head><title>evcc</title></head>' +
  '<body><div id="app"></div></body></html>';
export const STATE = { pvPower: 1000, loadpoints: [{ title: "Carport" }] };
export const WS_WELCOME = JSON.stringify({ pvPower: 1000 });

/** Verhalten von /api/auth/status: "cookie" prüft den Login-Cookie, sonst feste Antwort */
export type AuthMode = "cookie" | true | false | 501 | 403 | { delayMs: number };

export const FAKE_PASSWORD = "secret";
export const FAKE_COOKIE = "auth=valid";
export const FAKE_API_KEY = "Bearer key";

export interface FakeEvccOptions {
  /** Antwortet auf Upgrades mit 400 statt 101 */
  rejectUpgrade?: boolean;
  /** HTML der Startseite (Standard: INDEX_HTML) */
  indexHtml?: string;
}

export interface FakeEvcc {
  url: string;
  port: number;
  sockets: Set<Duplex>;
  /** Pro Test änderbar */
  auth: { mode: AuthMode; lastHeaders?: http.IncomingHttpHeaders };
  /** Antwort auf `/api/state?jq=[.loadpoints[].title]` und POST …/mode/<m> */
  loadpoints: FakeLoadpoints;
  stop(): Promise<void>;
}

export interface FakeLoadpoints {
  titles: string[];
  /** Antwort auf `/api/state?jq=[.consumers[]? | {name, title}]` */
  consumers: { name: string; title?: string }[];
  /** Aufgezeichnete Moduswechsel (Position 1-basiert) */
  modes: { position: number; mode: string; at: number }[];
  /** Statuscode statt 200 für Moduswechsel */
  modeStatus: number;
  modeDelayMs: number;
}

export async function startFakeEvcc(opts: FakeEvccOptions = {}, port = 0): Promise<FakeEvcc> {
  const state: FakeState = {
    opts,
    auth: { mode: "cookie" },
    loadpoints: createLoadpoints(),
    sockets: new Set<Duplex>(),
  };
  const server = createServer(state);
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    sockets: state.sockets,
    auth: state.auth,
    loadpoints: state.loadpoints,
    stop: () => stopServer(server, state.sockets),
  };
}

/** Zustand eines Fake-evcc, geteilt von HTTP- und Upgrade-Handlern */
interface FakeState {
  opts: FakeEvccOptions;
  auth: FakeEvcc["auth"];
  loadpoints: FakeLoadpoints;
  sockets: Set<Duplex>;
}

function createLoadpoints(): FakeLoadpoints {
  return {
    titles: STATE.loadpoints.map((lp) => lp.title),
    consumers: [],
    modes: [],
    modeStatus: 200,
    modeDelayMs: 0,
  };
}

function createServer(state: FakeState): http.Server {
  const server = http.createServer((req, res) => {
    if (!crossOriginAllowed(req))
      return void res.writeHead(403).end("cross-origin request detected");
    handle(req, res, state).catch((err: unknown) => failRequest(res, err));
  });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex) => upgrade(req, socket, state));
  return server;
}

/** Fehler eines Handlers: 500 mit Meldung, nach gesendeten Headern Verbindung schließen */
function failRequest(res: ServerResponse, err: unknown): void {
  if (res.headersSent) return void res.destroy();
  res.writeHead(500).end(err instanceof Error ? err.message : String(err));
}

function stopServer(server: http.Server, sockets: Set<Duplex>): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
    for (const socket of sockets) socket.destroy();
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, state: FakeState) {
  const [path, query = ""] = (req.url ?? "/").split("?");
  if (req.method === "POST" && path === "/echo") return echo(req, res);
  if (path === "/api/auth/status") return authStatus(req, res, state.auth);
  if (req.method === "POST" && path === "/api/auth/login") return login(req, res);
  if (path === "/") return sendIndex(req, res, state.opts);
  if (path === "/slow") return slow(res);
  const mode = /^\/api\/loadpoints\/(\d+)\/mode\/([a-z]+)$/.exec(path);
  if (req.method === "POST" && mode) {
    return setMode(res, state.loadpoints, Number(mode[1]), mode[2]);
  }
  if (path === "/api/state") return sendState(req, res, query, state.loadpoints);
  res.writeHead(404).end("not found");
}

function sendIndex(req: IncomingMessage, res: ServerResponse, opts: FakeEvccOptions) {
  send(req, res, opts.indexHtml ?? INDEX_HTML, {
    "content-type": "text/html; charset=UTF-8",
    etag: '"index-etag"',
    "cache-control": "no-store",
  });
}

/** Antwortet verzögert, damit der Client vorher abbrechen kann */
async function slow(res: ServerResponse) {
  await new Promise((resolve) => setTimeout(resolve, 100));
  res.writeHead(200, { "content-type": "text/plain" }).end("slow");
}

/** `/api/state`: Titel bzw. Verbraucher je nach `jq`, sonst der ganze State */
function sendState(req: IncomingMessage, res: ServerResponse, query: string, lps: FakeLoadpoints) {
  const jq = new URLSearchParams(query).get("jq");
  const body = jq === CONSUMERS_JQ ? lps.consumers : jq === TITLES_JQ ? lps.titles : STATE;
  send(req, res, JSON.stringify(body), { "content-type": "application/json" });
}

const TITLES_JQ = "[.loadpoints[].title]";
const CONSUMERS_JQ = "[.consumers[]? | {name, title}]";

async function setMode(res: ServerResponse, lps: FakeLoadpoints, position: number, mode: string) {
  if (lps.modeDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, lps.modeDelayMs));
  if (lps.modeStatus !== 200) return void res.writeHead(lps.modeStatus).end("mode failed");
  if (position < 1 || position > lps.titles.length) return void res.writeHead(400).end("bad lp");
  lps.modes.push({ position, mode, at: Date.now() });
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(mode));
}

function send(
  req: IncomingMessage,
  res: ServerResponse,
  body: string,
  headers: http.OutgoingHttpHeaders,
) {
  const gzip = String(req.headers["accept-encoding"] ?? "").includes("gzip");
  const data = gzip ? gzipSync(body) : Buffer.from(body);
  res.writeHead(200, {
    ...headers,
    ...(gzip ? { "content-encoding": "gzip", vary: "Accept-Encoding" } : {}),
    "content-length": data.length,
  });
  res.end(req.method === "HEAD" ? undefined : data);
}

async function echo(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const body = JSON.stringify({ body: Buffer.concat(chunks).toString(), headers: req.headers });
  res.writeHead(200, { "content-type": "application/json" }).end(body);
}

async function authStatus(req: IncomingMessage, res: ServerResponse, auth: FakeEvcc["auth"]) {
  auth.lastHeaders = req.headers;
  const mode = auth.mode;
  if (typeof mode === "object") await new Promise((resolve) => setTimeout(resolve, mode.delayMs));
  if (mode === 501 || mode === 403) return void res.writeHead(mode).end("error");
  const loggedIn =
    req.headers.cookie?.includes(FAKE_COOKIE) || req.headers.authorization === FAKE_API_KEY;
  const value = mode === "cookie" ? Boolean(loggedIn) : mode === true;
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
}

async function login(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const { password } = JSON.parse(Buffer.concat(chunks).toString()) as { password?: string };
  if (password !== FAKE_PASSWORD) return void res.writeHead(401).end("Invalid password");
  res.writeHead(200, { "set-cookie": `${FAKE_COOKIE}; Path=/; HttpOnly` }).end();
}

function upgrade(req: IncomingMessage, socket: Duplex, state: FakeState) {
  if (rejectUpgrade(req, socket, state.opts)) return;
  state.sockets.add(socket);
  socket.on("close", () => state.sockets.delete(socket));
  socket.on("error", () => socket.destroy());
  acceptUpgrade(req, socket);
  socket.write(encodeFrame(1, Buffer.from(WS_WELCOME)));
  let buffer: Buffer = Buffer.alloc(0);
  socket.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    buffer = consumeFrames(buffer, socket);
  });
}

/** 400 ohne WebSocket-Upgrade (bzw. mit `rejectUpgrade`), 403 bei fremder Origin; `true`, wenn abgelehnt */
function rejectUpgrade(req: IncomingMessage, socket: Duplex, opts: FakeEvccOptions): boolean {
  if (opts.rejectUpgrade || req.headers.upgrade?.toLowerCase() !== "websocket") {
    socket.end("HTTP/1.1 400 Bad Request\r\ncontent-length: 11\r\n\r\nbad request");
    return true;
  }
  if (!originMatchesHost(req)) {
    socket.end("HTTP/1.1 403 Forbidden\r\ncontent-length: 18\r\n\r\norigin not allowed");
    return true;
  }
  return false;
}

function acceptUpgrade(req: IncomingMessage, socket: Duplex) {
  const accept = createHash("sha1")
    .update(String(req.headers["sec-websocket-key"]) + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Wie evcc ab 0.320.0 (Go http.CrossOriginProtection) für schreibende Methoden */
function crossOriginAllowed(req: IncomingMessage): boolean {
  if (SAFE_METHODS.has(req.method ?? "GET")) return true;
  // Wie Go (Header.Get): ein leerer Wert zählt als fehlend
  const site = req.headers["sec-fetch-site"];
  if (site) return site === "same-origin" || site === "none";
  return originMatchesHost(req);
}

/**
 * Wie evcc bei schreibenden HTTP-Anfragen ohne Sec-Fetch-Site und beim WebSocket (coder/websocket):
 * eine Origin muss zum Host der Anfrage passen, ohne Origin ist alles erlaubt
 */
function originMatchesHost(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (!URL.canParse(origin)) return false;
  return new URL(origin).host.toLowerCase() === String(req.headers.host).toLowerCase();
}

/** Unmaskierter Server-Frame (Payload < 64 KiB) */
export function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  const header =
    len < 126
      ? Buffer.from([0x80 | opcode, len])
      : Buffer.from([0x80 | opcode, 126, len >> 8, len & 0xff]);
  return Buffer.concat([header, payload]);
}

/** Verarbeitet vollständige Client-Frames: Text wird gespiegelt, Close beendet */
function consumeFrames(input: Buffer, socket: Duplex): Buffer {
  let buffer: Buffer = input;
  for (let frame = readFrame(buffer); frame; frame = readFrame(buffer)) {
    buffer = frame.rest;
    if (frame.opcode === 1) socket.write(encodeFrame(1, frame.payload));
    if (frame.opcode === 8) socket.end(encodeFrame(8, Buffer.alloc(0)));
  }
  return buffer;
}

interface ClientFrame {
  opcode: number;
  payload: Buffer;
  rest: Buffer;
}

/** Liest einen maskierten Client-Frame (Payload < 64 KiB), `null` solange er unvollständig ist */
function readFrame(buffer: Buffer): ClientFrame | null {
  if (buffer.length < 6) return null;
  const opcode = buffer[0] & 0x0f;
  let len = buffer[1] & 0x7f;
  let offset = 2;
  if (len === 126) {
    len = buffer.readUInt16BE(2);
    offset = 4;
  }
  if (buffer.length < offset + 4 + len) return null;
  const mask = buffer.subarray(offset, offset + 4);
  const payload = Buffer.from(
    buffer.subarray(offset + 4, offset + 4 + len).map((b, i) => b ^ mask[i % 4]),
  );
  return { opcode, payload, rest: buffer.subarray(offset + 4 + len) };
}
