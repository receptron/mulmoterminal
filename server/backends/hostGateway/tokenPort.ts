// The token port (#3620): the port a gateway's `ssh -L` points at. Every request and every upgrade
// must carry the token; one that does is replayed, minus the token, to this server's usual port on
// loopback, and one that does not is refused before anything behind the gate sees it.
//
// A gate in front of the usual port rather than a second listener on the same app, so nothing behind
// it has to know which port a request came in on: a route or upgrade handler added later is behind
// the gate without being told.
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { REMOTE_TOKEN_HEADER, tokenMatches } from "./remoteToken.js";
import { joinSockets } from "./remoteUpgrade.js";

const UNAUTHORIZED = 401;
const BAD_GATEWAY = 502;
const LOOPBACK = "127.0.0.1";

export interface TokenPortOptions {
  token: string;
  /** The usual port this server listens on, reached on loopback. */
  targetPort: number;
}

/** What is replayed: everything the gateway sent except the token. Host stays as sent, since the
 *  host guard behind the gate judges it the same whichever port carried it. Pure. */
export function replayedHeaders(headers: IncomingHttpHeaders): Record<string, string | string[]> {
  return Object.fromEntries(
    Object.entries(headers).flatMap(([name, value]): [string, string | string[]][] =>
      value === undefined || name.toLowerCase() === REMOTE_TOKEN_HEADER ? [] : [[name, value]],
    ),
  );
}

const replay = (req: IncomingMessage, targetPort: number) =>
  request({ host: LOOPBACK, port: targetPort, method: req.method, path: req.url, headers: replayedHeaders(req.headers) });

function forwardRequest(req: IncomingMessage, res: ServerResponse, targetPort: number): void {
  const upstream = replay(req, targetPort);
  upstream.on("response", (upstreamRes) => {
    res.writeHead(upstreamRes.statusCode ?? BAD_GATEWAY, upstreamRes.statusMessage, upstreamRes.rawHeaders);
    upstreamRes.pipe(res);
  });
  upstream.on("error", (err) => {
    if (!res.headersSent) res.writeHead(BAD_GATEWAY, { "content-type": "text/plain" });
    res.end(`token port: cannot reach ${LOOPBACK}:${targetPort}: ${err.message}`);
  });
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
}

function forwardUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, targetPort: number): void {
  const upstream = replay(req, targetPort);
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
  // Not a 101: the server behind refused the upgrade, and the gateway hears its status.
  upstream.on("response", (res) => {
    socket.end(`HTTP/1.1 ${res.statusCode ?? BAD_GATEWAY} ${res.statusMessage ?? ""}\r\nconnection: close\r\n\r\n`);
    res.resume();
  });
  upstream.on("upgrade", (res, upstreamSocket, upstreamHead) => joinSockets(socket, head, res, upstreamSocket, upstreamHead));
  upstream.end();
}

export function createTokenPortServer(options: TokenPortOptions): Server {
  const allowed = (req: IncomingMessage) => tokenMatches(req.headers[REMOTE_TOKEN_HEADER], options.token);
  const server = createServer((req, res) => {
    if (allowed(req)) return forwardRequest(req, res, options.targetPort);
    res.writeHead(UNAUTHORIZED, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "this port is for a MulmoTerminal gateway and needs its token" }));
  });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (allowed(req)) return forwardUpgrade(req, socket, head, options.targetPort);
    socket.end(`HTTP/1.1 ${UNAUTHORIZED} Unauthorized\r\nconnection: close\r\n\r\n`);
  });
  return server;
}
