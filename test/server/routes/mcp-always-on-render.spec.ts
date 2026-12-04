// @vitest-environment node
// A claude or codex project cell handed `render` only because it is always on (#3858) reaches it on
// a url carrying the always-on marker, and that url must not serve presentBrep: that tool runs the
// agent's JavaScript in the server with no sandbox, which only a folder that switched render on has
// accepted. The unmarked url — the folder's own registration — keeps serving it.
import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { makeTempDir } from "../../support/tempDir";
import { isRecord } from "../../../common/isRecord.js";

const HOME = makeTempDir("mt-always-on-render-");
const REAL_HOME = process.env.HOME;
process.env.HOME = HOME;
const { mountMcpRoutes } = await import("../../../server/routes/mcp-routes.js");
const { drainPersistQueues } = await import("../../../server/session/reaping/persist-drain.js");

afterAll(async () => {
  await drainPersistQueues();
  if (REAL_HOME === undefined) delete process.env.HOME;
  else process.env.HOME = REAL_HOME;
  rmSync(HOME, { recursive: true, force: true });
});

const app = express();
app.use(express.json());
mountMcpRoutes(app, { publish: () => {}, guiCallHistory: () => null });
const call = routeCall(app);
const ACCEPT = { accept: "application/json, text/event-stream" };

function rpcResult(text: string): Record<string, unknown> {
  const line = text.split("\n").find((l) => l.startsWith("data:"));
  const payload: unknown = JSON.parse((line ?? "").replace(/^data:\s*/, ""));
  return isRecord(payload) && isRecord(payload.result) ? payload.result : {};
}

async function listedTools(route: string): Promise<string[]> {
  const { tools } = rpcResult((await call(route, jsonPost({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, ACCEPT))).text);
  return Array.isArray(tools) ? tools.flatMap((tool) => (isRecord(tool) && typeof tool.name === "string" ? [tool.name] : [])) : [];
}

async function callRefusal(route: string, name: string): Promise<string> {
  const result = rpcResult((await call(route, jsonPost({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: {} } }, ACCEPT))).text);
  const first = Array.isArray(result.content) ? result.content[0] : undefined;
  return result.isError === true && isRecord(first) && typeof first.text === "string" ? first.text : "";
}

describe("the render url with the always-on marker", () => {
  it("serves the render tools except presentBrep", async () => {
    const tools = await listedTools(`/api/mcp/render/${randomUUID()}?alwaysOn=1`);
    expect(tools).toContain("presentChart");
    expect(tools).not.toContain("presentBrep");
  });

  it("refuses presentBrep when it is named anyway, and says how to get it", async () => {
    expect(await callRefusal(`/api/mcp/render/${randomUUID()}?alwaysOn=1`, "presentBrep")).toMatch(/switch the "render" tool group on/);
  });
});

describe("the render url a folder registered", () => {
  it("still serves presentBrep", async () => {
    expect(await listedTools(`/api/mcp/render/${randomUUID()}`)).toContain("presentBrep");
  });

  it("is not narrowed by a marker with another value", async () => {
    expect(await listedTools(`/api/mcp/render/${randomUUID()}?alwaysOn=0`)).toContain("presentBrep");
  });
});
