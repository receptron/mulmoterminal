// @vitest-environment node
// A question from the agent's call to what the Overview is served (#4229), over this server's own store and wiring.
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, expect, it, vi } from "vitest";
import { fakePtyEntry } from "../../helpers/fakePtyEntry";
import { jsonPost, routeCall } from "../../helpers/routeCall";

const home = vi.hoisted(() => ({ dir: "" }));
vi.mock("../../../server/config/env.js", async (original) => {
  home.dir = mkdtempSync(path.join(tmpdir(), "overview-"));
  return { ...(await original<object>()), MULMOTERMINAL_HOME: home.dir };
});
vi.mock("../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<object>()),
  tmuxAvailable: () => false,
  tmuxCaptureVisiblePaneAsync: async () => null,
}));
const { ptys } = await import("../../../server/session/registry.js");
const { mountOverviewOnHost } = await import("../../../server/routes/overview-on-host.js");
const { askUserDeps } = await import("../../../server/routes/ask-user-on-host.js");
const { mountAskAnswerRoutes, mountAskUserTool } = await import("../../../server/routes/ask-user-routes.js");

const S = "11111111-2222-4333-8444-5555555555dd";
const option = (label: string) => ({ label, consequence: "…" });
const ARGS = { decision: "Which side?", background: "…", options: [option("Left"), option("Right")], recommended: "Left", reason: "…" };

afterAll(async () => {
  ptys.delete(S);
  await rm(home.dir, { recursive: true, force: true });
});

it("lists what an agent has asked, until it is put away", async () => {
  const app = express();
  app.use(express.json());
  const deps = askUserDeps({ publish: () => undefined, isAllowedOrigin: () => true });
  mountAskUserTool(app, deps);
  mountAskAnswerRoutes(app, deps);
  mountOverviewOnHost(app, async () => []);
  const call = routeCall(app);
  ptys.set(S, fakePtyEntry({ agent: "claude" }));
  expect((await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }))).body.message).toContain("on the user's Overview");
  const { waiting } = (await call("/api/overview")).body;
  expect(waiting).toMatchObject([{ asked: { session: S, decision: "Which side?", status: "open" } }]);
  const [{ asked }] = Array.isArray(waiting) ? waiting : [];
  expect((await call(`/api/asked/${S}/dismiss`, jsonPost({ id: asked.id, attempts: 0 }))).status).toBe(200);
  expect((await call("/api/overview")).body.waiting).toEqual([]);
});
