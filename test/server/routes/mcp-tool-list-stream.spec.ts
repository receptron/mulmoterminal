// @vitest-environment node
// GET on the GUI MCP url holds a stream an agent's client keeps open, and a reload of the installed
// plugins tells it the tool list changed (#3714). POST stays stateless; this stream is the only state.
import { describe, it, expect, afterAll, afterEach } from "vitest";
import http from "node:http";
import { randomUUID } from "node:crypto";
import express from "express";
import { takeScratchHome } from "../../support/scratchHome.js";

const scratchHome = takeScratchHome("mt-mcp-stream-");
const { mountMcpRoutes } = await import("../../../server/routes/mcp-routes.js");
const { notifyToolListChanged, openToolListStreamCount } = await import("../../../server/mcp/toolListStreams.js");

const app = express();
app.use(express.json());
mountMcpRoutes(app, { publish: () => undefined, guiCallHistory: () => null });
const server = http.createServer(app);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (address === null || typeof address === "string") throw new Error("the test server has no port");
const { port } = address;

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  scratchHome.release();
});

const opened: http.ClientRequest[] = [];
afterEach(() => opened.splice(0).forEach((req) => req.destroy()));

interface Stream {
  status: number;
  contentType: string;
  text: () => string;
}

const until = async (condition: () => boolean): Promise<void> => {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const openStream = (path: string): Promise<Stream> =>
  new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port, path, headers: { accept: "text/event-stream" } }, (res) => {
      const chunks: string[] = [];
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => chunks.push(chunk));
      resolve({ status: res.statusCode ?? 0, contentType: String(res.headers["content-type"]), text: () => chunks.join("") });
    });
    req.on("error", reject);
    opened.push(req);
  });

const LIST_CHANGED = '"method":"notifications/tools/list_changed"';

describe("GUI MCP tool-list stream", () => {
  it.each(["/api/mcp/{id}", "/api/mcp/render/{id}"])("GET %s stays open and carries list_changed after a reload", async (route) => {
    const stream = await openStream(route.replace("{id}", randomUUID()));
    expect(stream.status).toBe(200);
    expect(stream.contentType).toContain("text/event-stream");
    await until(() => openToolListStreamCount() === 1);
    expect(stream.text()).not.toContain(LIST_CHANGED);
    expect(notifyToolListChanged()).toBe(1);
    await until(() => stream.text().includes(LIST_CHANGED));
    expect(stream.text()).toContain("event: message\ndata: ");
  });

  it("forgets a stream once the client goes away", async () => {
    await openStream(`/api/mcp/${randomUUID()}`);
    await until(() => openToolListStreamCount() === 1);
    opened.splice(0).forEach((req) => req.destroy());
    await until(() => openToolListStreamCount() === 0);
    expect(notifyToolListChanged()).toBe(0);
  });

  it("refuses a bad session id and an unknown group, opening nothing", async () => {
    expect((await openStream("/api/mcp/not-a-session")).status).toBe(400);
    expect((await openStream(`/api/mcp/nogroup/${randomUUID()}`)).status).toBe(404);
    expect(openToolListStreamCount()).toBe(0);
  });

  it("still refuses DELETE: there is no session to tear down", async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, path: `/api/mcp/${randomUUID()}`, method: "DELETE" }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end();
    });
    expect(status).toBe(405);
  });
});

describe("the GUI MCP server", () => {
  it("declares that its tool list can change", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/mcp/${randomUUID()}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } },
      }),
    });
    expect(await res.text()).toContain('"listChanged":true');
  });
});
