// @vitest-environment node
// A question from the agent's call to what the Overview is served, and to its end (#4229), over this server's own store and wiring.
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

const { mountHookRoute } = await import("../../../server/routes/hook-routes.js");
const { conversationHooks } = await import("../../../server/routes/conversation-hooks.js");
const { askedQuestions } = await import("../../../server/session/asked/asked-on-host.js");

const S = "11111111-2222-4333-8444-5555555555dd";
const option = (label: string) => ({ label, consequence: "…" });
const ARGS = { decision: "Which side?", background: "…", options: [option("Left"), option("Right")], recommended: "Left", reason: "…" };

afterAll(async () => {
  ptys.delete(S);
  await rm(home.dir, { recursive: true, force: true });
});

function serve() {
  const app = express();
  app.use(express.json());
  const deps = askUserDeps({ publish: () => undefined, isAllowedOrigin: () => true });
  mountAskUserTool(app, deps);
  mountAskAnswerRoutes(app, deps);
  mountOverviewOnHost(app, async () => []);
  const nothing = () => undefined;
  const later = async () => undefined;
  mountHookRoute(app, {
    setWorking: nothing,
    setWaiting: nothing,
    raiseDialog: nothing,
    setBackground: nothing,
    publishActivity: nothing,
    forgetTitle: nothing,
    noteTitleTurn: nothing,
    noteWorkPhase: nothing,
    maybeGenerateTitle: later,
    recordToolCallStart: later,
    recordToolCallEnd: later,
    publishDirConfig: nothing,
    publishFileWrite: nothing,
    publishPromptSubmitted: nothing,
    publishQuestion: nothing,
    uiPort: "0",
    ...conversationHooks(),
  });
  ptys.set(S, fakePtyEntry({ agent: "claude" }));
  return routeCall(app);
}

it("lists what an agent has asked, until it is put away", async () => {
  const call = serve();
  expect((await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }))).body.message).toContain("on the user's Overview");
  const { waiting } = (await call("/api/overview")).body;
  expect(waiting).toMatchObject([{ asked: { session: S, decision: "Which side?", status: "open" } }]);
  const [{ asked }] = Array.isArray(waiting) ? waiting : [];
  expect((await call(`/api/asked/${S}/dismiss`, jsonPost({ id: asked.id, attempts: 0 }))).status).toBe(200);
  expect((await call("/api/overview")).body.waiting).toEqual([]);
});

it("drops it when the agent goes to another conversation, and not when the same one starts again", async () => {
  const call = serve();
  const started = (source: string, session_id: string) =>
    call("/api/hook", jsonPost({ hook_event_name: "SessionStart", source, session_id }, { "x-mt-session": S }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  await started("resume", S);
  await started("compact", S);
  expect(await askedQuestions.of(S)).not.toBeNull();
  await started("resume", "22222222-3333-4444-8555-666666666666");
  expect(await askedQuestions.of(S)).toBeNull();
});
