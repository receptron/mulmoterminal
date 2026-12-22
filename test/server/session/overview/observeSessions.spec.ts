// @vitest-environment node
// Which sessions the overview looks at, and whether it may answer them (#4225).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DIALOG_EVENT } from "../../../../common/dialogEvent.js";
import { PERMISSION_DIALOG } from "../../../../server/session/permissionPrompt.js";
import type { TimedCall } from "../../../../server/session/overview/openDialog.js";

const m = vi.hoisted(() => ({
  held: vi.fn(async (): Promise<string[] | null> => []),
  available: vi.fn(() => true),
  repoForDir: vi.fn(),
}));
vi.mock("../../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<typeof import("../../../../server/infra/process/tmux.js")>()),
  tmuxHeldSessionIdsAsync: m.held,
  tmuxAvailable: m.available,
}));
vi.mock("../../../../server/git/forge-support.js", async (original) => ({
  ...(await original<typeof import("../../../../server/git/forge-support.js")>()),
  repoForDir: m.repoForDir,
}));

const registry = await import("../../../../server/session/registry.js");
const { noteOtherWrite, stopWatchingOtherWrites, watchOtherWrites } = await import("../../../../server/session/write-to-session.js");
const { forgetLeftOpen, leftOpenAfterHook, noteLeftOpen } = await import("../../../../server/session/activity/left-open.js");
const { answerPermission, forgetAnsweredQuestion } = await import("../../../../server/session/answerQuestion.js");
const { observeSessions } = await import("../../../../server/session/overview/observeSessions.js");

const asked: TimedCall = {
  toolUseId: "q1",
  toolName: "AskUserQuestion",
  toolInput: { questions: [{ question: "Which?", header: "", options: [{ label: "A" }], multiSelect: false }] },
  status: "running",
  at: 50,
};
type PtyEntry = NonNullable<ReturnType<typeof registry.ptys.get>>;
const ID = "11111111-2222-4333-8444-5555555555aa";
const OTHER = "11111111-2222-4333-8444-5555555555bb";

const attach = (id: string, over: Partial<PtyEntry> = {}): void => {
  registry.ptys.set(id, { agent: "claude", cwd: `/w/${id}`, active: false, ...over } as PtyEntry);
};
const screenOf = vi.fn(async () => "");
const observe = (calls: TimedCall[] = []) => observeSessions({ callsOf: async () => calls, screenOf });
const idsOf = async () => (await observe()).map((seen) => seen.session);

beforeEach(() => {
  m.held.mockResolvedValue([]);
  m.available.mockReturnValue(true);
  m.repoForDir.mockResolvedValue(null);
});
afterEach(() => {
  [ID, OTHER].forEach((id) => {
    registry.ptys.delete(id);
    registry.activity.delete(id);
    registry.openQuestions.delete(id);
    registry.lastHookEvent.delete(id);
    registry.permissionAsks.delete(id);
    forgetLeftOpen(id);
    forgetAnsweredQuestion(id);
    registry.translationWorkerIds.delete(id);
    stopWatchingOtherWrites(id);
  });
});

describe("which sessions are observed", () => {
  it("counts a session once, attached or left in tmux, and no shell", async () => {
    attach(ID);
    attach(OTHER, { agent: "shell" });
    m.held.mockResolvedValue([ID, OTHER]);
    expect(await idsOf()).toEqual([ID]);
  });

  it("counts a survivor only when it ever ran a turn", async () => {
    m.held.mockResolvedValue([ID, OTHER]);
    registry.activity.set(ID, { working: true });
    expect(await idsOf()).toEqual([ID]);
  });

  it("keeps a session that attaches while tmux is being asked", async () => {
    registry.activity.set(ID, { working: true });
    m.held.mockImplementation(async () => {
      attach(ID);
      return [ID];
    });
    expect(await idsOf()).toEqual([ID]);
  });

  it("leaves out a hidden worker", async () => {
    attach(ID);
    registry.translationWorkerIds.add(ID);
    expect(await idsOf()).toEqual([]);
  });

  it("fails when tmux cannot be asked, and reads none where there is no tmux", async () => {
    m.held.mockResolvedValue(null);
    await expect(observe()).rejects.toThrow("tmux");
    m.available.mockReturnValue(false);
    expect(await observe()).toEqual([]);
  });
});

describe("whether it may be answered from here", () => {
  const ask = (): void => {
    registry.openQuestions.set(ID, new Set(["q1"]));
    registry.lastHookEvent.set(ID, "PreToolUse");
    watchOtherWrites(ID, "q1");
  };

  it("may, for the dialog being watched and untouched", async () => {
    attach(ID);
    ask();
    expect((await observe([asked]))[0]).toMatchObject({ blocked: true, answerable: true, waitingSinceMs: 50 });
  });

  it("may not once something was typed into it", async () => {
    attach(ID);
    ask();
    noteOtherWrite(ID);
    expect((await observe([asked]))[0]).toMatchObject({ blocked: true, answerable: false });
  });

  it("may not once a hook has closed it, though its call is still recorded as running", async () => {
    attach(ID);
    ask();
    registry.openQuestions.set(ID, new Set());
    registry.lastHookEvent.set(ID, "Notification");
    expect((await observe([asked]))[0]).toMatchObject({ blocked: true, answerable: false });
  });

  it("may not after a restart, though the session is attached again", async () => {
    attach(ID);
    registry.activity.set(ID, { working: true, waiting: true, event: DIALOG_EVENT, at: 9 });
    expect((await observe([asked]))[0]).toMatchObject({ blocked: true, answerable: false, question: { toolUseId: "q1" } });
  });
});

describe("a permission request", () => {
  const ASK = { toolName: "Edit", toolInput: { file_path: "/w/app.ts" } };
  const ON_SCREEN = [
    " Do you want to make this edit to app.ts?",
    " ❯ 1. Yes",
    "   2. Yes, allow all edits during this session (shift+tab)",
    "   3. No, and tell Claude what to do differently (esc)",
  ].join("\n");
  const edit: TimedCall = { toolUseId: "b1", toolName: ASK.toolName, toolInput: ASK.toolInput, status: "running", at: 70 };
  beforeEach(() => {
    attach(ID);
    registry.permissionAsks.set(ID, ASK);
    registry.lastHookEvent.set(ID, "Notification");
    watchOtherWrites(ID, PERMISSION_DIALOG);
    screenOf.mockReset();
    screenOf.mockResolvedValue("$ ");
  });
  const blocked = async () => (await observe([edit]))[0]?.blocked;

  it("is waited on under a subagent's hooks, with no screen read", async () => {
    registry.lastHookEvent.set(ID, "PreToolUse");
    expect((await observe([edit]))[0]).toMatchObject({ blocked: true, question: null, waitingSinceMs: 70 });
    expect(screenOf).not.toHaveBeenCalled();
  });

  it("is over once denied, though a denial sends no hook and its notification is still the newest", async () => {
    noteOtherWrite(ID);
    expect(await blocked()).toBe(false);
  });

  it("is still waited on when what was typed only moved its cursor, or the screen cannot be read", async () => {
    noteOtherWrite(ID);
    screenOf.mockResolvedValue(ON_SCREEN);
    expect(await blocked()).toBe(true);
    screenOf.mockRejectedValue(new Error("copy mode"));
    expect(await blocked()).toBe(true);
  });

  it("is over once answered from the phone, before the agent's next hook", async () => {
    const answered = await answerPermission(
      {
        askOf: () => ASK,
        otherWriteCount: () => 0,
        dialogGeneration: () => 1,
        watchedDialog: () => PERMISSION_DIALOG,
        callsOf: async () => [edit],
        screenOf: async () => ON_SCREEN,
        takesKeys: () => true,
        write: () => true,
      },
      { sessionId: ID, toolUseId: "b1", allow: false },
    );
    expect(answered).toEqual({ ok: true });
    expect(await blocked()).toBe(false);
  });
});

describe("what a restart left open", () => {
  const RESTORED = { working: true, waiting: true, event: DIALOG_EVENT, at: 9 };
  beforeEach(() => {
    attach(ID);
    registry.activity.set(ID, RESTORED);
    noteLeftOpen(ID, RESTORED);
  });

  it("is still waited on after its terminal was viewed without an answer", async () => {
    registry.activity.set(ID, { ...RESTORED, waiting: false });
    registry.lastHookEvent.set(ID, "UserPromptSubmit"); // a codex turn's start, re-read on reattach
    expect((await observe())[0]).toMatchObject({ blocked: true, question: null });
  });

  it("is not revived by a subagent's hook once the conversation was cleared", async () => {
    leftOpenAfterHook(ID, { event: "SessionStart", source: "clear" });
    registry.lastHookEvent.set(ID, "PreToolUse");
    expect((await observe([asked]))[0]).toMatchObject({ blocked: false });
  });
});

describe("the repository", () => {
  it("is named by its host and path on a forge this app cannot act on, and read once per directory", async () => {
    attach(ID, { cwd: "/w/elsewhere" });
    m.repoForDir.mockClear();
    m.repoForDir.mockResolvedValue({ repo: null, forge: { host: "code.example.org", path: "team/app", kind: "unknown", webUrl: null } });
    expect((await observe())[0]?.repo).toBe("code.example.org/team/app");
    await observe();
    expect(m.repoForDir).toHaveBeenCalledTimes(1);
  });
});
