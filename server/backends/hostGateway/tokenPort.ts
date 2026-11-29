// The token port (#3620): the port a gateway's `ssh -L` points at. Every request and every upgrade
// must carry the token; one that does is replayed, minus the token, to this server's usual port on the
// loopback address it is bound to, and one that does not is refused before anything behind the gate
// sees it.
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

export interface TokenPortOptions {
  token: string;
  /** The loopback address this server itself is bound to, and its usual port. */
  targetHost: string;
  targetPort: number;
}

type Target = Pick<TokenPortOptions, "targetHost" | "targetPort">;
type Headers = Record<string, string | string[]>;

// RFC 9110 §7.6.1: these describe one connection, not the message, so a proxy does not pass them on.
const HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"]);

const connectionNominated = (headers: IncomingHttpHeaders): Set<string> =>
  new Set(
    [headers.connection ?? []]
      .flat()
      .flatMap((value) => value.split(","))
      .map((name) => name.trim().toLowerCase()),
  );

const keptHeaders = (headers: IncomingHttpHeaders, dropped: (name: string) => boolean): Headers =>
  Object.fromEntries(
    Object.entries(headers).flatMap(([name, value]): [string, string | string[]][] =>
      value === undefined || dropped(name.toLowerCase()) ? [] : [[name, value]],
    ),
  );

/** What an upgrade is replayed with: everything the gateway sent except the token. Connection and
 *  Upgrade stay, since they ARE the upgrade. Host stays as sent, since the host guard behind the gate
 *  judges it the same whichever port carried it. Pure. */
export const replayedHeaders = (headers: IncomingHttpHeaders): Headers => keptHeaders(headers, (name) => name === REMOTE_TOKEN_HEADER);

/** What an ordinary request or response is passed on with: no token, and no hop-by-hop field,
 *  including those its Connection names. Pure. */
export function forwardedHeaders(headers: IncomingHttpHeaders): Headers {
  const nominated = connectionNominated(headers);
  return keptHeaders(headers, (name) => name === REMOTE_TOKEN_HEADER || HOP_BY_HOP.has(name) || nominated.has(name));
}

const replay = (req: IncomingMessage, target: Target, headers: Headers) =>
  request({ host: target.targetHost, port: target.targetPort, method: req.method, path: req.url, headers });

function forwardRequest(req: IncomingMessage, res: ServerResponse, target: Target): void {
  const upstream = replay(req, target, forwardedHeaders(req.headers));
  upstream.on("response", (upstreamRes) => {
    // Cut short after the head was sent, the answer can only be ended as broken, not replaced.
    upstreamRes.on("error", () => res.destroy());
    upstreamRes.on("close", () => {
      if (!upstreamRes.complete) res.destroy();
    });
    res.writeHead(upstreamRes.statusCode ?? BAD_GATEWAY, upstreamRes.statusMessage, forwardedHeaders(upstreamRes.headers));
    upstreamRes.pipe(res);
  });
  upstream.on("error", (err) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(BAD_GATEWAY, { "content-type": "text/plain" });
    res.end(`token port: cannot reach ${target.targetHost}:${target.targetPort}: ${err.message}`);
  });
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
}

function forwardUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, target: Target): void {
  const upstream = replay(req, target, replayedHeaders(req.headers));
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
    if (allowed(req)) return forwardRequest(req, res, options);
    res.writeHead(UNAUTHORIZED, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "this port is for a MulmoTerminal gateway and needs its token" }));
  });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (allowed(req)) return forwardUpgrade(req, socket, head, options);
    socket.end(`HTTP/1.1 ${UNAUTHORIZED} Unauthorized\r\nconnection: close\r\n\r\n`);
  });
  return server;
}
