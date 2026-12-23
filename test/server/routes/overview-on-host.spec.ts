// @vitest-environment node
// A question from the agent's call to what the Overview is served, and to its end (#4229), over this server's own store and wiring.
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, expect, it, vi } from "vitest";
import { fakePty, fakePtyEntry } from "../../helpers/fakePtyEntry";
import { jsonPost, routeCall } from "../../helpers/routeCall";

const home = vi.hoisted(() => ({ dir: "" }));
const pane = vi.hoisted((): { written: [string, string][]; takes: (chunk: string) => boolean; isPsmux: boolean; shows: string | null } => ({
  written: [],
  takes: () => true,
  isPsmux: false,
  shows: null,
}));
vi.mock("../../../server/config/env.js", async (original) => {
  home.dir = mkdtempSync(path.join(tmpdir(), "overview-"));
  return { ...(await original<object>()), MULMOTERMINAL_HOME: home.dir };
});
vi.mock("../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<object>()),
  tmuxAvailable: () => false,
  tmuxHeldSessionIdsAsync: async () => [],
  tmuxClearStartupMark: async () => undefined,
  tmuxIsPsmux: () => pane.isPsmux,
  tmuxStartedHere: () => true,
  tmuxKeyRouteNow: () => ({ pane: { inMode: false, inputOff: false }, clients: [{ pid: process.pid, readonly: false, keyTable: "root" }] }),
  tmuxAgentPaneAlone: () => true,
  tmuxWriteToPane: (...write: [string, string]) => pane.written.push(write) > 0 && pane.takes(write[1]),
  tmuxCaptureVisiblePaneAsync: async () => pane.shows,
}));
const { activity, ptys } = await import("../../../server/session/registry.js");
const { noteDialogHook } = await import("../../../server/session/activity/dialog-record.js");
const { mountOverviewOnHost } = await import("../../../server/routes/overview-on-host.js");
const { askedQuestions } = await import("../../../server/session/asked/asked-on-host.js");
const { noteOtherWrite } = await import("../../../server/session/write-to-session.js");
const { askUserDeps } = await import("../../../server/routes/ask-user-on-host.js");
const { mountAskAnswerRoutes, mountAskUserTool } = await import("../../../server/routes/ask-user-routes.js");

const { clearedTranscripts } = await import("../../../server/session/transcript/cleared-transcripts.js");
const { mountHookRoute } = await import("../../../server/routes/hook-routes.js");

const S = "11111111-2222-4333-8444-5555555555dd";
const [FORK, OTHER] = ["22222222-3333-4444-8555-666666666666", "33333333-4444-4555-8666-777777777777"];
const option = (label: string) => ({ label, consequence: "…" });
const FIGURE = { mermaid: "graph LR; A-->B", caption: "A, then B" };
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
  });
  ptys.set(S, fakePtyEntry({ agent: "claude" }));
  return routeCall(app);
}

it("lists what an agent has asked, until it is put away", async () => {
  const call = serve();
  expect((await call("/api/plugin/askUser", jsonPost({ ...ARGS, figure: FIGURE }, { "x-mulmoterminal-session": S }))).body.message).toContain(
    "on the user's Overview",
  );
  const { waiting } = (await call("/api/overview")).body;
  expect(waiting).toMatchObject([{ asked: { session: S, decision: "Which side?", figure: FIGURE, status: "open" } }]);
  const [{ asked }] = Array.isArray(waiting) ? waiting : [];
  expect((await call(`/api/asked/${S}/dismiss`, jsonPost({ id: asked.id, attempts: 0 }))).status).toBe(200);
  expect((await call("/api/overview")).body.waiting).toEqual([]);
});

it("types the answer into the agent's terminal, and lists the question no longer", async () => {
  const call = serve();
  const written: string[] = [];
  ptys.set(S, fakePtyEntry({ tmux: false, term: { ...fakePty(), pid: process.pid, write: (data) => void written.push(String(data)) } }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  const { waiting } = (await call("/api/overview")).body;
  const [{ asked }] = Array.isArray(waiting) ? waiting : [];
  expect((await call(`/api/asked/${S}/answer`, jsonPost({ id: asked.id, attempts: 0, option: 1 }))).status).toBe(200);
  expect(written.join("")).toContain('\u001b[200~My answer to "Which side?": Right');
  expect(written.at(-1)).toBe("\r");
  expect((await call("/api/overview")).body.waiting).toEqual([]);
});

it("types into the agent's own pane where there is tmux, and nothing into its client, which may show a popup", async () => {
  const call = serve();
  const client = vi.fn();
  pane.written = [];
  ptys.set(S, fakePtyEntry({ tmux: true, term: { ...fakePty(), pid: process.pid, write: client } }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  const { waiting } = (await call("/api/overview")).body;
  const [{ asked }] = Array.isArray(waiting) ? waiting : [];
  expect((await call(`/api/asked/${S}/answer`, jsonPost({ id: asked.id, attempts: 0, option: 1 }))).status).toBe(200);
  expect(pane.written.map(([id]) => id)).toEqual([S, S]);
  expect(pane.written[0]?.[1]).toContain('My answer to "Which side?": Right');
  expect(pane.written[1]?.[1]).toBe("\r");
  expect(client).not.toHaveBeenCalled();
});

it("asks nothing for a shell", async () => {
  const call = serve();
  ptys.set(S, fakePtyEntry({ agent: "shell" }));
  expect((await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }))).body.message).toContain("cannot be used here");
  expect(await askedQuestions.of(S)).toBeNull();
});

it("reads the agent's own screen for whether a dialog of before still stands", async () => {
  const call = serve();
  pane.written = [];
  ptys.set(S, fakePtyEntry({ tmux: true, term: { ...fakePty(), pid: process.pid } }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  noteDialogHook(S, { event: "PermissionRequest", at: 1, toolName: "Bash", toolInput: {} });
  const id = (await askedQuestions.of(S))?.id;
  const answer = async (attempts: number) => (await call(`/api/asked/${S}/answer`, jsonPost({ id, attempts, option: 1 }))).status;
  pane.shows = "❯ 1. Yes\n  2. No";
  expect([await answer(0), pane.written]).toEqual([409, []]);
  pane.shows = "❯ ";
  expect([await answer(1), pane.written.length]).toEqual([200, 2]);
  pane.shows = null;
  activity.delete(S);
});

it("types through the client on psmux, whose panes no recorder tells", async () => {
  const call = serve();
  const client: string[] = [];
  [pane.written, pane.isPsmux] = [[], true];
  ptys.set(S, fakePtyEntry({ tmux: true, term: { ...fakePty(), pid: process.pid, write: (chunk: string) => client.push(chunk) } }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  const asked = await askedQuestions.of(S);
  expect((await call(`/api/asked/${S}/answer`, jsonPost({ id: asked?.id, attempts: 0, option: 1 }))).status).toBe(200);
  pane.isPsmux = false;
  expect(client[0]).toContain('My answer to "Which side?": Right');
  expect(client.slice(1)).toEqual(["\r"]);
  expect(pane.written).toEqual([]);
});

it.each([
  ["tmux did not write its text", (chunk: string) => chunk === "\r", 1],
  ["tmux did not write its Enter", (chunk: string) => chunk !== "\r", 2],
  ["something else was typed between its text and its Enter", (chunk: string) => noteOtherWrite(S) === undefined && chunk !== "", 1],
])("says that an answer may have arrived when %s", async (_what, takes, writes) => {
  const call = serve();
  pane.written = [];
  pane.takes = takes;
  ptys.set(S, fakePtyEntry({ tmux: true, term: { ...fakePty(), pid: process.pid } }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  const asked = await askedQuestions.of(S);
  await call(`/api/asked/${S}/answer`, jsonPost({ id: asked?.id, attempts: 0, option: 1 }));
  expect(await askedQuestions.of(S)).toMatchObject({ status: "unknown" });
  expect(pane.written).toHaveLength(writes);
  pane.takes = () => true;
});

it("belongs to the conversation that asked: not to another one, and still to that one over a fork and back", async () => {
  const call = serve();
  const started = (source: string, session_id: string) =>
    call("/api/hook", jsonPost({ hook_event_name: "SessionStart", source, session_id, cwd: home.dir }, { "x-mt-session": S }));
  const listed = async () => (await call("/api/overview")).body.waiting;
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  await started("resume", S);
  await started("compact", S);
  await started("fork", FORK);
  expect(clearedTranscripts.has(S)).toBe(true);
  expect(await listed()).toHaveLength(1);
  // What a restart of an agent whose fork is still empty does.
  await started("resume", S);
  expect(clearedTranscripts.has(S)).toBe(false);
  expect(await listed()).toHaveLength(1);
  await started("resume", OTHER);
  expect(await listed()).toEqual([]);
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  expect(await listed()).toHaveLength(1);
});
