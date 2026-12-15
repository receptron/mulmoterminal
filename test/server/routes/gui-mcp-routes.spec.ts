// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { routeCall, jsonPost } from "../../helpers/routeCall";

const registration = vi.hoisted(() => ({
  registerGuiMcpGroup: vi.fn(async () => ({ ok: true, message: "" })),
  unregisterGuiMcpGroup: vi.fn(async () => ({ ok: true, message: "" })),
  registeredGuiMcpGroups: vi.fn(async (): Promise<string[]> => ["render"]),
  groupsForDirectoryConfig: vi.fn(async (): Promise<string[] | null> => ["render"]),
}));
vi.mock("../../../server/infra/process/gui-mcp-registration.js", () => registration);
const syncAntigravityMcpConfig = vi.hoisted(() => vi.fn());
vi.mock("../../../server/agents/antigravity/antigravity-mcp.js", () => ({ syncAntigravityMcpConfig }));

const { mountGuiMcpRoutes } = await import("../../../server/routes/gui-mcp-routes.js");

const app = express();
app.use(express.json());
mountGuiMcpRoutes(app);
const call = routeCall(app);

let cwd = "";
beforeEach(() => {
  vi.clearAllMocks();
  cwd = mkdtempSync(path.join(os.tmpdir(), "gui-mcp-route-"));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const flip = () => call("/api/gui-mcp-groups", jsonPost({ cwd, group: "render", enabled: true }));

describe("POST /api/gui-mcp-groups", () => {
  it("rewrites the directory's agy config from the groups now registered", async () => {
    await flip();
    expect(syncAntigravityMcpConfig).toHaveBeenCalledWith(expect.any(String), ["render"]);
  });

  // The switch itself succeeded; only the derived file is skipped, because a failed lookup written
  // into it as "none" would remove the other groups' entries (#4048).
  it("leaves the agy config alone when the groups could not be read", async () => {
    registration.groupsForDirectoryConfig.mockResolvedValueOnce(null);
    const res = await flip();
    expect(res.status).toBe(200);
    expect(syncAntigravityMcpConfig).not.toHaveBeenCalled();
  });
});

describe("GET /api/gui-mcp-groups", () => {
  // The launcher reads a non-OK answer as unknown; `[]` would make a worktree launch REMOVE groups.
  it("answers a lookup that failed as an error, not as no groups", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    registration.registeredGuiMcpGroups.mockRejectedValueOnce(new Error("half-written"));
    const res = await call(`/api/gui-mcp-groups?cwd=${encodeURIComponent(cwd)}`);
    expect(res.status).toBe(503);
    expect(res.body).not.toHaveProperty("groups");
  });

  it("answers the groups the lookup found", async () => {
    const res = await call(`/api/gui-mcp-groups?cwd=${encodeURIComponent(cwd)}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groups: ["render"] });
  });

  it("answers a directory it cannot inspect as an error, not as no groups", async () => {
    const res = await call(`/api/gui-mcp-groups?cwd=${encodeURIComponent(path.join(cwd, "no-such-dir"))}`);
    expect(res.status).toBe(404);
    expect(res.body).not.toHaveProperty("groups");
  });

  it("answers a lookup that found nothing as no groups", async () => {
    registration.registeredGuiMcpGroups.mockResolvedValueOnce([]);
    const res = await call(`/api/gui-mcp-groups?cwd=${encodeURIComponent(cwd)}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groups: [] });
  });
});
