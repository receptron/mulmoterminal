// @vitest-environment node
// The gateway's every connection to a remote, against a real token port (#3620): a stub of the remote's
// usual port behind the gate, and the gateway's JSON forward, byte proxy, probe, WebSocket forward and
// session relay pointed at the gate with the right token, a wrong one, and none.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import express from "express";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import { createPubSub } from "../../../../server/infra/async/pubsub";
import { REMOTE_TOKEN_HEADER } from "../../../../server/backends/hostGateway/remoteToken";
import { createTokenPortServer } from "../../../../server/backends/hostGateway/tokenPort";
import { mountRemoteForwardRoutes } from "../../../../server/backends/hostGateway/remoteForwardRoutes";
import { mountRemoteBytesRoutes } from "../../../../server/backends/hostGateway/remoteBytesRoutes";
import { loadRemoteHosts, mountRemoteHostsRoutes } from "../../../../server/backends/hostGateway/remoteHostsRoutes";
import { createRemoteUpgradeHandler } from "../../../../server/backends/hostGateway/remoteUpgrade";
import { startRemoteSessionsRelay, type RemoteSessionsRelay } from "../../../../server/backends/hostGateway/remoteSessionsRelay";
import type { RemoteRoute } from "../../../../common/remoteRoutes";

const TOKEN = "k".repeat(43);
const WRONG = "z".repeat(43);
const LOCAL_VERSION = "13.0.0";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const SANDBOXED = { "content-security-policy": "sandbox", "x-content-type-options": "nosniff" };
const ROUTES: Record<string, RemoteRoute> = { status: { method: "GET", path: "/api/git-status", key: "cwd", access: "read", query: ["cwd"] } };
const RELAY_WAIT_MS = 1500;

const reached: IncomingHttpHeaders[] = [];
let behind: Server;
let gate: Server;
let gateway: Server;
let gatewayPort = 0;
let configFile = "";
let relay: RemoteSessionsRelay | null = null;

const portOf = (server: Server) => (server.address() as AddressInfo).port;
const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  return portOf(server);
};

function remoteStub(): Server {
  const server = createServer((req, res) => {
    reached.push(req.headers);
    const url = new URL(req.url ?? "", "https://x");
    if (url.pathname === "/api/update-status")
      return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ version: "13.2.0", install: "npm" }));
    if (url.pathname === "/api/files/raw") return void res.writeHead(200, { "content-type": "image/png", ...SANDBOXED }).end(PNG);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }));
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    if (!req.url?.startsWith("/ws?")) return;
    reached.push(req.headers);
    wss.handleUpgrade(req, socket, head, (ws) => ws.send("remote-terminal"));
  });
  createPubSub([server]);
  return server;
}

const hostsFrom = () => loadRemoteHosts(configFile).hosts;

beforeAll(async () => {
  behind = remoteStub();
  gate = createTokenPortServer({ token: TOKEN, targetHost: "127.0.0.1", targetPort: await listen(behind) });
  const origin = `http://127.0.0.1:${await listen(gate)}`;
  configFile = path.join(mkdtempSync(path.join(tmpdir(), "token-gw-")), "config.json");
  const remoteHosts = [
    { id: "lx", url: origin, token: TOKEN },
    { id: "bad", url: origin, token: WRONG },
    { id: "none", url: origin },
  ];
  writeFileSync(configFile, JSON.stringify({ remoteHosts }));
  const app = express();
  mountRemoteForwardRoutes(app, { remoteHosts: hostsFrom, routes: ROUTES });
  mountRemoteBytesRoutes(app, { remoteHosts: hostsFrom });
  mountRemoteHostsRoutes(app, { configFile, localVersion: () => LOCAL_VERSION });
  gateway = createServer(app);
  const upgrade = createRemoteUpgradeHandler({ isAllowedOrigin: () => true, remoteHosts: hostsFrom });
  gateway.on("upgrade", (req, socket, head) => void upgrade(req, socket, head));
  gatewayPort = await listen(gateway);
});

afterAll(async () => {
  relay?.stop();
  [gateway, gate, behind].forEach((server) => server.closeAllConnections());
  await Promise.all([gateway, gate, behind].map((server) => new Promise((resolve) => server.close(resolve))));
});

beforeEach(() => {
  reached.length = 0;
});

const get = (urlPath: string, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: gatewayPort, path: urlPath, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });

describe("the config", () => {
  it("loads a host's token and keeps it out of what the browser is sent", async () => {
    expect(hostsFrom().map((host) => [host.id, host.token])).toEqual([
      ["lx", TOKEN],
      ["bad", WRONG],
      ["none", undefined],
    ]);
    const answer = await get("/api/remote-hosts");
    expect(answer.body.toString()).not.toContain(TOKEN);
    expect(answer.body.toString()).not.toContain(WRONG);
  });
});

describe("the probe", () => {
  it("is reachable with the token, and says the token was refused otherwise", async () => {
    const { hosts } = JSON.parse((await get("/api/remote-hosts")).body.toString());
    expect(hosts.map((host: { id: string; state: string }) => [host.id, host.state])).toEqual([
      ["lx", "reachable"],
      ["bad", "token-refused"],
      ["none", "token-refused"],
    ]);
  });
});

describe("the JSON forward and the byte proxy", () => {
  it("reach the remote with the token, which the remote never sees", async () => {
    expect((await get("/remote/lx/api/git-status?cwd=%2Fsrv%2Fp")).status).toBe(200);
    const picture = await get("/remote/lx/bytes/api/files/raw?cwd=%2Fsrv%2Fp&path=pic.png");
    expect(picture.status).toBe(200);
    expect(picture.body.equals(PNG)).toBe(true);
    expect(reached).toHaveLength(2);
    reached.forEach((headers) => expect(headers[REMOTE_TOKEN_HEADER]).toBeUndefined());
  });

  it.each(["bad", "none"])("are refused for %s before the remote sees anything", async (id) => {
    const answers = await Promise.all([
      get(`/remote/${id}/api/git-status?cwd=%2Fsrv%2Fp`),
      get(`/remote/${id}/bytes/api/files/raw?cwd=%2Fsrv%2Fp&path=pic.png`),
    ]);
    answers.forEach((answer) => expect(answer.status).not.toBe(200));
    expect(reached).toHaveLength(0);
  });

  it("does not let a browser's own token header stand in for the host's", async () => {
    expect((await get("/remote/none/api/git-status?cwd=%2Fsrv%2Fp", { [REMOTE_TOKEN_HEADER]: TOKEN })).status).not.toBe(200);
    expect(reached).toHaveLength(0);
  });
});

const openTerminal = (id: string, headers: Record<string, string> = {}) =>
  new Promise<string>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${gatewayPort}/remote/${id}/ws?session=s1`, { headers });
    ws.on("message", (data) => {
      resolve(String(data));
      ws.close();
    });
    ws.on("unexpected-response", (_req, res) => resolve(`refused:${res.statusCode}`));
    ws.on("error", () => resolve("error"));
  });

describe("the WebSocket forward", () => {
  it("opens the remote's terminal with the token, which the remote never sees", async () => {
    expect(await openTerminal("lx")).toBe("remote-terminal");
    expect(reached).toHaveLength(1);
    expect(reached[0]?.[REMOTE_TOKEN_HEADER]).toBeUndefined();
  });

  it("is refused without the host's token, whatever the browser sends", async () => {
    expect(await openTerminal("bad")).toBe("refused:401");
    expect(await openTerminal("none", { [REMOTE_TOKEN_HEADER]: TOKEN })).toBe("refused:401");
    expect(reached).toHaveLength(0);
  });
});

describe("the session relay", () => {
  it("subscribes with the token, and never connects without it", async () => {
    const published: unknown[] = [];
    relay = startRemoteSessionsRelay({ hosts: hostsFrom, usable: async () => true, publish: (_channel, data) => published.push(data), reconcile_ms: 60_000 });
    await new Promise((resolve) => setTimeout(resolve, RELAY_WAIT_MS));
    expect(published).toContainEqual({ host: "lx", resync: true });
    expect(published).not.toContainEqual({ host: "bad", resync: true });
    expect(published).not.toContainEqual({ host: "none", resync: true });
  });
});
