// @vitest-environment node
// The token port against real sockets: a stub of this server's usual port (HTTP that echoes, a
// WebSocket endpoint, and the real pub/sub) with the gate in front of it.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import { io } from "socket.io-client";
import { createPubSub } from "../../../../server/infra/async/pubsub";
import { REMOTE_TOKEN_HEADER } from "../../../../server/backends/hostGateway/remoteToken";
import { createTokenPortServer, forwardedHeaders, replayedHeaders } from "../../../../server/backends/hostGateway/tokenPort";

const TOKEN = "t".repeat(40);
const WRONG = "w".repeat(40);
const HANDSHAKE_TIMEOUT_MS = 3000;

let behind: Server;
let gate: Server;
let gatePort = 0;
const seenUpgradeHeaders: IncomingHttpHeaders[] = [];

const portOf = (server: Server) => (server.address() as AddressInfo).port;
const listen = (server: Server) => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));

beforeAll(async () => {
  behind = createServer((req, res) => {
    if (req.url === "/api/broken") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.write("part");
      return void setTimeout(() => res.socket?.destroy(), 50);
    }
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      res.writeHead(201, { "content-type": "application/json", "x-behind": "yes" });
      res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() }));
    });
  });
  const wss = new WebSocketServer({ noServer: true });
  behind.on("upgrade", (req, socket, head) => {
    if (!req.url?.startsWith("/ws?")) return;
    seenUpgradeHeaders.push(req.headers);
    wss.handleUpgrade(req, socket, head, (ws) => ws.on("message", (data) => ws.send(`echo:${String(data)}`)));
  });
  createPubSub([behind]);
  await listen(behind);
  gate = createTokenPortServer({ token: TOKEN, targetHost: "127.0.0.1", targetPort: portOf(behind) });
  await listen(gate);
  gatePort = portOf(gate);
});

afterAll(async () => {
  await new Promise((resolve) => gate.close(resolve));
  behind.closeAllConnections();
  await new Promise((resolve) => behind.close(resolve));
});

interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

const send = (method: string, path: string, headers: Record<string, string>, body?: string) =>
  new Promise<Answer>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: gatePort, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on("error", reject);
    req.end(body);
  });

const withToken = (token: string) => ({ [REMOTE_TOKEN_HEADER]: token });

describe("replayedHeaders", () => {
  it("drops the token and keeps everything else as sent", () => {
    expect(replayedHeaders({ host: "127.0.0.1:34632", origin: "http://127.0.0.1:34632", [REMOTE_TOKEN_HEADER]: TOKEN, "x-a": ["1", "2"] })).toEqual({
      host: "127.0.0.1:34632",
      origin: "http://127.0.0.1:34632",
      "x-a": ["1", "2"],
    });
  });
});

describe("forwardedHeaders", () => {
  it("drops the token, every hop-by-hop field, and the fields Connection names", () => {
    expect(
      forwardedHeaders({
        host: "127.0.0.1:34632",
        connection: "keep-alive, X-Hop",
        "keep-alive": "timeout=5",
        "transfer-encoding": "chunked",
        te: "trailers",
        trailer: "x-t",
        upgrade: "h2c",
        "proxy-connection": "keep-alive",
        "x-hop": "private",
        [REMOTE_TOKEN_HEADER]: TOKEN,
        "content-type": "text/plain",
        "content-length": "4",
      }),
    ).toEqual({ host: "127.0.0.1:34632", "content-type": "text/plain", "content-length": "4" });
  });
  it("keeps everything when there is nothing of the connection's to drop", () => {
    expect(forwardedHeaders({ origin: "http://127.0.0.1:1", "x-a": ["1", "2"] })).toEqual({ origin: "http://127.0.0.1:1", "x-a": ["1", "2"] });
  });
});

describe("the token port over HTTP", () => {
  it("replays a request with the token, body, origin and status intact, without the token", async () => {
    const answer = await send("POST", "/api/thing?x=1", { ...withToken(TOKEN), origin: "http://127.0.0.1:34632", "content-type": "text/plain" }, "payload");
    expect(answer.status).toBe(201);
    expect(answer.headers["x-behind"]).toBe("yes");
    const seen = JSON.parse(answer.body);
    expect(seen).toMatchObject({ method: "POST", url: "/api/thing?x=1", body: "payload" });
    expect(seen.headers.origin).toBe("http://127.0.0.1:34632");
    expect(seen.headers[REMOTE_TOKEN_HEADER]).toBeUndefined();
  });

  it("passes on none of the connection's own fields", async () => {
    const answer = await send("GET", "/api/thing", { ...withToken(TOKEN), connection: "x-hop", "x-hop": "private" });
    const seen = JSON.parse(answer.body);
    expect(seen.headers["x-hop"]).toBeUndefined();
    expect(answer.headers["x-behind"]).toBe("yes");
  });

  it("ends the answer as broken when the server behind breaks off after the head", async () => {
    const outcome = await new Promise<string>((resolve) => {
      const req = request({ host: "127.0.0.1", port: gatePort, path: "/api/broken", headers: withToken(TOKEN) }, (res) => {
        res.on("data", () => undefined);
        res.on("end", () => resolve("ended"));
        res.on("aborted", () => resolve("broken"));
        res.on("error", () => resolve("broken"));
      });
      req.on("error", () => resolve("broken"));
      req.end();
      setTimeout(() => resolve("hung"), HANDSHAKE_TIMEOUT_MS);
    });
    expect(outcome).toBe("broken");
  });

  it.each([
    ["no token", {}],
    ["a wrong token", withToken(WRONG)],
    ["a prefix of the token", withToken(TOKEN.slice(1))],
  ])("refuses %s, for the API and the page alike", async (_name, headers) => {
    const answers = await Promise.all(["/api/thing", "/", "/index.html"].map((path) => send("GET", path, headers)));
    answers.forEach((answer) => {
      expect(answer.status).toBe(401);
      expect(answer.headers["x-behind"]).toBeUndefined();
      expect(answer.body).not.toContain(TOKEN);
    });
  });
});

const openSocket = (headers: Record<string, string>) =>
  new Promise<string>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${gatePort}/ws?session=s1`, { headers });
    ws.on("open", () => ws.send("hi"));
    ws.on("message", (data) => {
      resolve(String(data));
      ws.close();
    });
    ws.on("unexpected-response", (_req, res) => resolve(`refused:${res.statusCode}`));
    ws.on("error", () => resolve("error"));
  });

describe("the token port for a WebSocket", () => {
  it("joins an upgrade carrying the token to the one behind, without the token", async () => {
    seenUpgradeHeaders.length = 0;
    expect(await openSocket(withToken(TOKEN))).toBe("echo:hi");
    expect(seenUpgradeHeaders).toHaveLength(1);
    expect(seenUpgradeHeaders[0]?.[REMOTE_TOKEN_HEADER]).toBeUndefined();
  });

  it("refuses an upgrade without the token, or with a wrong one, before it reaches anything", async () => {
    seenUpgradeHeaders.length = 0;
    expect(await openSocket({})).toBe("refused:401");
    expect(await openSocket(withToken(WRONG))).toBe("refused:401");
    expect(seenUpgradeHeaders).toHaveLength(0);
  });
});

const pubsubHandshake = (headers: Record<string, string>) =>
  new Promise<string>((resolve) => {
    const socket = io(`http://127.0.0.1:${gatePort}`, {
      path: "/ws/pubsub",
      transports: ["websocket"],
      reconnection: false,
      forceNew: true,
      extraHeaders: headers,
    });
    const done = (result: string) => {
      socket.close();
      resolve(result);
    };
    socket.on("connect", () => done("connected"));
    socket.on("connect_error", () => done("refused"));
    setTimeout(() => done("timeout"), HANDSHAKE_TIMEOUT_MS);
  });

describe("the token port for the pub/sub", () => {
  it("connects with the token", async () => {
    expect(await pubsubHandshake(withToken(TOKEN))).toBe("connected");
  });

  it("refuses without the token, or with a wrong one", async () => {
    expect(await pubsubHandshake({})).toBe("refused");
    expect(await pubsubHandshake(withToken(WRONG))).toBe("refused");
  });
});
