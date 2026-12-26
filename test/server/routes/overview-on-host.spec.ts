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
import type { QueuedIssue } from "../../../common/issueQueue.js";
import type { SpawnIssueSession } from "../../../server/session/spawn/issue-session-spawn.js";
import type { ToolCall } from "../../../server/session/types.js";

const home = vi.hoisted(() => ({ dir: "" }));
const pane = vi.hoisted(
  (): { written: [string, string][]; takes: (chunk: string) => boolean; refuses: boolean; isPsmux: boolean; shows: string | null; holds: boolean } => ({
    written: [],
    takes: () => true,
    refuses: false,
    isPsmux: false,
    shows: null,
    holds: false,
  }),
);
vi.mock("../../../server/config/env.js", async (original) => {
  home.dir = mkdtempSync(path.join(tmpdir(), "overview-"));
  return { ...(await original<object>()), MULMOTERMINAL_HOME: home.dir };
});
vi.mock("../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<object>()),
  tmuxAvailable: () => false,
  tmuxHeldSessionIdsAsync: async () => [],
  tmuxHasSessionAsync: async () => pane.holds,
  tmuxClearStartupMark: async () => undefined,
  tmuxIsPsmux: () => pane.isPsmux,
  tmuxStartedHere: () => true,
  tmuxKeyRouteNow: () => ({ pane: { inMode: false, inputOff: false }, clients: [{ pid: process.pid, readonly: false, keyTable: "root" }] }),
  tmuxAgentPaneAlone: () => true,
  tmuxWriteToPane: (...write: [string, string]) => {
    pane.written.push(write);
    if (pane.refuses) return "refused";
    return pane.takes(write[1]) ? "written" : "unsure";
  },
  tmuxCaptureAgentScreenAsync: async () => pane.shows,
}));
const { activity, ptys } = await import("../../../server/session/registry.js");
const { noteDialogHook } = await import("../../../server/session/activity/dialog-record.js");
const { mountOverview, mountPaneAndAskTools } = await import("../../../server/routes/app-routes.js");
const { askedQuestions } = await import("../../../server/session/asked/asked-on-host.js");
const { noteOtherWrite, stopWatchingOtherWrites, watchOtherWrites } = await import("../../../server/session/write-to-session.js");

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

const DIALOG_CALL = {
  toolUseId: "t1",
  toolName: "AskUserQuestion",
  toolInput: { questions: [{ question: "Which way?", header: "", options: [{ label: "Up" }, { label: "Down" }], multiSelect: false }] },
  status: "running",
  at: 1,
};
let calls: ToolCall[] = [];
let published: [string, unknown][] = [];
const queued = vi.fn<() => Promise<QueuedIssue[]>>(async () => []);

function serve() {
  [calls, published] = [[], []];
  const app = express();
  app.use(express.json());
  const deps = {
    publish: (channel: string, data: unknown) => void published.push([channel, data]),
    isAllowedOrigin: (origin?: string) => origin !== "https://elsewhere.example",
    spawnIssueSession: async (...[, , , , , options]: Parameters<SpawnIssueSession>) => {
      options?.onSeedSent?.();
      return { sessionId: "spawned", agent: "claude" as const, seedRuns: true };
    },
    toolStores: { toolCallsStore: { get: async (session: string) => (session === S ? calls : []) } },
  };
  mountPaneAndAskTools(app, deps);
  mountOverview(app, { ...deps, issueQueue: { items: queued, startHeld: async () => false, takeOut: async () => false, markSeen: async () => false } });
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

it("takes what the user wants done there too", async () => {
  expect((await serve()("/api/work-request", jsonPost({ text: "Make it dark" }))).status).toBe(200);
});

it("shows the questions also when the issue queue cannot be read, and says that of the queue alone", async () => {
  const call = serve();
  expect(await call("/api/overview")).toMatchObject({ body: { issues: [] } });
  queued.mockRejectedValueOnce(new Error("not JSON"));
  expect(await call("/api/overview")).toMatchObject({ status: 200, body: { waiting: expect.any(Array), issues: null } });
});

it("does not keep the questions back for as long as the issue queue is busy", async () => {
  const call = serve();
  queued.mockReturnValueOnce(new Promise(() => undefined));
  expect(await call("/api/overview")).toMatchObject({ status: 200, body: { waiting: expect.any(Array), issues: null } });
});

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

it.each([
  [{ option: 0 }, '": Left'],
  [{ option: 1 }, '": Right'],
  [{ option: 2 }, '": Neither'],
  [{ words: "First line\n  - second" }, '", in my own words: First line\n  - second'],
])("types answer %o into the agent's terminal, and lists the question no longer", async (given, typed) => {
  const call = serve();
  const written: string[] = [];
  ptys.set(S, fakePtyEntry({ tmux: false, term: { ...fakePty(), pid: process.pid, write: (data) => void written.push(String(data)) } }));
  await call("/api/plugin/askUser", jsonPost({ ...ARGS, options: [...ARGS.options, option("Neither")] }, { "x-mulmoterminal-session": S }));
  const { waiting } = (await call("/api/overview")).body;
  const [{ asked }] = Array.isArray(waiting) ? waiting : [];
  expect((await call(`/api/asked/${S}/answer`, jsonPost({ id: asked.id, attempts: 0, ...given }))).status).toBe(200);
  expect(written.join("")).toContain(`\u001b[200~My answer to "Which side?${typed}`);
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

it("asks for an agent that a restart left in tmux, and not for one that has ended", async () => {
  const call = serve();
  ptys.delete(S);
  activity.set(S, { working: true });
  const ask = async () => (await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }))).body.message;
  expect(await ask()).toContain("cannot be used here");
  pane.holds = true;
  expect(await ask()).toContain("on the user's Overview");
  pane.holds = false;
  activity.delete(S);
  await askedQuestions.forget(S);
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

it("shows the agent's own dialog with its question beside the one it put, until the screen shows it gone", async () => {
  const call = serve();
  ptys.set(S, fakePtyEntry({ tmux: true, term: { ...fakePty(), pid: process.pid } }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  noteDialogHook(S, { event: "PreToolUse", at: 1, toolName: "AskUserQuestion", toolInput: {}, toolUseId: "t1" });
  watchOtherWrites(S, "t1");
  calls = [DIALOG_CALL];
  const listed = async () => (await call("/api/overview")).body.waiting;
  expect(await listed()).toMatchObject([
    { asked: null, answerable: true, question: { toolUseId: "t1", questions: [{ question: "Which way?" }] } },
    { asked: { decision: "Which side?" }, question: null },
  ]);
  noteOtherWrite(S);
  pane.shows = "❯ 1. Up\n  2. Down";
  expect(await listed()).toMatchObject([{ asked: null, answerable: false }, { asked: { decision: "Which side?" } }]);
  pane.shows = "❯ ";
  expect(await listed()).toMatchObject([{ asked: { decision: "Which side?" } }]);
  pane.shows = null;
  activity.delete(S);
  stopWatchingOtherWrites(S);
});

it("tells every screen of a question put and of one answered, and takes no answer from another site", async () => {
  const call = serve();
  ptys.set(S, fakePtyEntry({ tmux: true, term: { ...fakePty(), pid: process.pid } }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  expect(published).toEqual([["asked", { session: S }]]);
  const body = { id: (await askedQuestions.of(S))?.id, attempts: 0, option: 1 };
  expect((await call(`/api/asked/${S}/answer`, jsonPost(body, { origin: "https://elsewhere.example" }))).status).toBe(403);
  expect((await call(`/api/asked/${S}/answer`, jsonPost(body))).status).toBe(200);
  expect(published).toEqual(Array.from({ length: 2 }, () => ["asked", { session: S }]));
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
  ["tmux did not confirm its text", (chunk: string) => chunk === "\r", 2],
  ["tmux did not confirm its Enter", (chunk: string) => chunk !== "\r", 2],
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

it("keeps the question open for another try when tmux refused its text", async () => {
  const call = serve();
  pane.written = [];
  pane.refuses = true;
  ptys.set(S, fakePtyEntry({ tmux: true, term: { ...fakePty(), pid: process.pid } }));
  await call("/api/plugin/askUser", jsonPost(ARGS, { "x-mulmoterminal-session": S }));
  const asked = await askedQuestions.of(S);
  await call(`/api/asked/${S}/answer`, jsonPost({ id: asked?.id, attempts: 0, option: 1 }));
  expect(await askedQuestions.of(S)).toMatchObject({ status: "undelivered" });
  expect(pane.written).toHaveLength(1);
  pane.refuses = false;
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
