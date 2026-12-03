// @vitest-environment node
// `POST /api/apps/call` (#3741): an app the user named, called for a session whatever its folder's
// groups — through the same broker an agent's MCP call uses, so the session's restriction still holds
// and the card reaches the Canvas the same way.
import { describe, it, expect, afterAll } from "vitest";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import express from "express";
import { makeTempDir } from "../../support/tempDir";
import { isRecord } from "../../../common/isRecord.js";

// The broker dispatches to THIS server's port, so the spec serves on a port of its own and names it
// as PORT before the config reads it.
const probe = http.createServer();
await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
const probeAddress = probe.address();
if (probeAddress === null || typeof probeAddress === "string") throw new Error("no port");
const port = probeAddress.port;
await new Promise<void>((resolve) => probe.close(() => resolve()));

const HOME = makeTempDir("mt-apps-call-");
const saved = { home: process.env.HOME, port: process.env.PORT };
process.env.HOME = HOME;
process.env.PORT = String(port);
const { mountMcpRoutes } = await import("../../../server/routes/mcp-routes.js");
const { rememberGuiGroupRestriction, sessionToolGroups } = await import("../../../server/session/registry.js");
const { drainPersistQueues } = await import("../../../server/session/reaping/persist-drain.js");

const dispatched: unknown[] = [];
const published: Record<string, unknown>[] = [];
const app = express();
app.use(express.json());
app.post("/api/plugin/presentChart", (req, res) => {
  dispatched.push(req.body);
  res.json({ message: "drawn", data: { title: "t" } });
});
app.post("/api/agent/toolResult", (req, res) => {
  published.push(isRecord(req.body) ? req.body : {});
  res.json({ ok: true });
});
mountMcpRoutes(app, { publish: () => undefined, guiCallHistory: () => null });
const server = app.listen(port, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", () => resolve()));

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await drainPersistQueues();
  if (saved.home === undefined) delete process.env.HOME;
  else process.env.HOME = saved.home;
  if (saved.port === undefined) delete process.env.PORT;
  else process.env.PORT = saved.port;
  rmSync(HOME, { recursive: true, force: true });
});

const callApp = async (body: unknown) => {
  const res = await fetch(`http://127.0.0.1:${port}/api/apps/call`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json: unknown = await res.json();
  return { status: res.status, body: isRecord(json) ? json : {} };
};
const textOf = (body: Record<string, unknown>): string =>
  (Array.isArray(body.content) ? body.content : []).map((part) => (isRecord(part) && typeof part.text === "string" ? part.text : "")).join("");

describe("POST /api/apps/call", () => {
  it("calls the app for the session, publishes its card, and answers what the agent would be told", async () => {
    const sessionId = randomUUID();
    const { status, body } = await callApp({ sessionId, toolName: "presentChart", arguments: { option: {} } });
    expect(status).toBe(200);
    expect(body.isError).not.toBe(true);
    expect(textOf(body)).toContain("drawn");
    expect(dispatched.at(-1)).toEqual({ option: {} });
    expect(published.at(-1)).toMatchObject({ sessionId, toolName: "presentChart" });
  });

  it("learns nothing about the session's groups", async () => {
    const sessionId = randomUUID();
    await callApp({ sessionId, toolName: "presentChart", arguments: {} });
    expect(sessionToolGroups(sessionId)).toEqual([]);
  });

  it("refuses an app outside a limited session's groups, as the agent's call would be", async () => {
    const sessionId = randomUUID();
    rememberGuiGroupRestriction(sessionId, ["data"]);
    const before = dispatched.length;
    const { status, body } = await callApp({ sessionId, toolName: "presentChart" });
    expect(status).toBe(200);
    expect(body.isError).toBe(true);
    expect(dispatched).toHaveLength(before);
  });

  it.each(["spawnBackgroundChat", "manageSharedApp"])("refuses %s, which is not offered this way, before dispatching", async (toolName) => {
    const before = dispatched.length;
    const { status, body } = await callApp({ sessionId: randomUUID(), toolName });
    expect(status).toBe(403);
    expect(String(body.error)).toContain(toolName);
    expect(dispatched).toHaveLength(before);
  });

  it("answers 404, naming the list, for a name no app has", async () => {
    const before = dispatched.length;
    const { status, body } = await callApp({ sessionId: randomUUID(), toolName: "noSuchApp" });
    expect(status).toBe(404);
    expect(String(body.error)).toContain("app list");
    expect(dispatched).toHaveLength(before);
  });

  it.each([
    [{ toolName: "presentChart" }, "sessionId"],
    [{ sessionId: "not-a-session", toolName: "presentChart" }, "sessionId"],
    [{ sessionId: randomUUID(), toolName: "../x" }, "toolName"],
    [{ sessionId: randomUUID(), toolName: "presentChart", arguments: [1] }, "arguments"],
  ])("answers 400 to a malformed body %j", async (body, field) => {
    const { status, body: answer } = await callApp(body);
    expect(status).toBe(400);
    expect(String(answer.error)).toContain(field);
  });
});

describe("GET /api/apps/:toolName", () => {
  const describeApp = async (toolName: string) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/apps/${toolName}`);
    const json: unknown = await res.json();
    return { status: res.status, body: isRecord(json) ? json : {} };
  };

  it("answers the app's description, group and the JSON Schema of its arguments", async () => {
    const { status, body } = await describeApp("presentChart");
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: "presentChart", group: "render" });
    expect(typeof body.description).toBe("string");
    expect(body.parameters).toMatchObject({ type: "object" });
  });

  it.each([
    ["noSuchApp", 404],
    ["spawnBackgroundChat", 403],
    ["manageSharedApp", 403],
    ["1a", 400],
  ])("refuses %s as a call would (%i)", async (toolName, expected) => {
    const { status, body } = await describeApp(toolName);
    expect(status).toBe(expected);
    expect(typeof body.error).toBe("string");
  });
});

describe("GET /api/apps", () => {
  const appsFor = async (query: string) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/apps${query}`);
    const json: unknown = await res.json();
    const body = isRecord(json) ? json : {};
    const names = (Array.isArray(body.apps) ? body.apps : []).flatMap((tool) => (isRecord(tool) && typeof tool.toolName === "string" ? [tool.toolName] : []));
    return { status: res.status, names, body };
  };

  it("lists every app a call would accept, whatever groups the session learned", async () => {
    const { status, names } = await appsFor(`?sessionId=${randomUUID()}`);
    expect(status).toBe(200);
    expect(names).toContain("presentChart");
    expect(names).not.toContain("spawnBackgroundChat");
    expect(names).not.toContain("manageSharedApp");
  });

  it("cuts the list to a limited session's groups", async () => {
    const sessionId = randomUUID();
    rememberGuiGroupRestriction(sessionId, ["data"]);
    const { names } = await appsFor(`?sessionId=${sessionId}`);
    expect(names).not.toContain("presentChart");
    expect(names.length).toBeGreaterThan(0);
  });

  // #3838: the file tree reads which files an app opens from this list, so a declaration has to
  // survive the trip from the plugin's definition.js to the answer.
  it("carries the files an app declares it opens, and nothing for an app that declares none", async () => {
    const { body } = await appsFor(`?sessionId=${randomUUID()}`);
    const apps = (Array.isArray(body.apps) ? body.apps : []).filter(isRecord);
    const retouch = apps.find((tool) => tool.toolName === "retouchPhoto");
    expect(retouch?.opensFiles).toEqual({
      extensions: [".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".bmp"],
      pathArgument: "imagePath",
      arguments: { adjustments: {} },
    });
    expect(apps.find((tool) => tool.toolName === "editVideo")?.opensFiles).toEqual({
      extensions: [".mp4", ".webm", ".mov"],
      pathArgument: "videoPath",
      arguments: {},
    });
    expect(apps.find((tool) => tool.toolName === "presentChart")).not.toHaveProperty("opensFiles");
  });

  it.each(["", "?sessionId=nope"])("answers 400 without a session (%s)", async (query) => {
    expect((await appsFor(query)).status).toBe(400);
  });
});
