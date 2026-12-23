// @vitest-environment node
// Which sessions the overview looks at, and whether it may answer them (#4225).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecordedCall } from "../../../../common/askQuestion.js";
import type { DialogHook } from "../../../../server/session/activity/open-dialogs.js";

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

// The real one writes the user's own activity file.
vi.mock("../../../../server/session/registry.js", async (original) => ({
  ...(await original<typeof import("../../../../server/session/registry.js")>()),
  persistActivityState: () => undefined,
}));

const registry = await import("../../../../server/session/registry.js");
const { forgetUserInputClock, noteOtherWrite, stopWatchingOtherWrites, watchOtherWrites } = await import("../../../../server/session/write-to-session.js");
const { noteDialogHook } = await import("../../../../server/session/activity/dialog-record.js");
const { observeSessions } = await import("../../../../server/session/overview/observeSessions.js");

const asked: RecordedCall = {
  toolUseId: "q1",
  toolName: "AskUserQuestion",
  toolInput: { questions: [{ question: "Which?", header: "", options: [{ label: "A" }], multiSelect: false }] },
  status: "running",
};
type PtyEntry = NonNullable<ReturnType<typeof registry.ptys.get>>;
const ID = "11111111-2222-4333-8444-5555555555aa";
const OTHER = "11111111-2222-4333-8444-5555555555bb";

const attach = (id: string, over: Partial<PtyEntry> = {}): void => {
  registry.ptys.set(id, { agent: "claude", cwd: `/w/${id}`, active: false, ...over } as PtyEntry);
};
const screenOf = vi.fn(async (): Promise<string | null> => null);
const hook = (event: string, over: Partial<DialogHook> = {}): void => noteDialogHook(ID, { event, at: Date.now(), ...over });
const observe = (calls: RecordedCall[] = []) => observeSessions({ callsOf: async () => calls, screenOf, asked: async () => [] });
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
    registry.translationWorkerIds.delete(id);
    stopWatchingOtherWrites(id);
    forgetUserInputClock(id);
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

const ask = (toolUseId = "q1"): void => {
  hook("PreToolUse", { toolName: "AskUserQuestion", toolUseId });
  watchOtherWrites(ID, toolUseId);
};
const seen = async (calls: RecordedCall[] = [asked]) => (await observe(calls))[0];

describe("a question", () => {
  beforeEach(() => attach(ID));

  it("may be answered from here while it is the dialog being watched, untouched", async () => {
    ask();
    expect(await seen()).toMatchObject({ blocked: true, answerable: true, waitingSinceMs: expect.any(Number), question: { toolUseId: "q1" } });
    noteOtherWrite(ID);
    expect(await seen()).toMatchObject({ blocked: true, answerable: false });
  });

  it("may not while a subagent is stopped too, since the screen may show that one", async () => {
    ask();
    hook("PermissionRequest", { toolName: "Bash", toolInput: {}, agentId: "sub" });
    expect(await seen()).toMatchObject({ blocked: true, answerable: false });
  });

  it("is over once a hook ended it, though its call is still recorded as running", async () => {
    ask();
    hook("UserPromptSubmit");
    expect(await seen()).toMatchObject({ blocked: false, answerable: false, question: null });
  });

  it("is not the older one a later dialog finds still recorded as running", async () => {
    hook("PermissionRequest", { toolName: "Bash", toolInput: {} });
    expect(await seen()).toMatchObject({ blocked: true, question: null });
  });
});

describe("a permission request", () => {
  const BASH = { toolName: "Bash", toolInput: { command: "rm x" } };
  beforeEach(() => {
    attach(ID);
    screenOf.mockReset();
    screenOf.mockResolvedValue("❯ ");
    hook("PermissionRequest", BASH);
  });

  it("is waited on with no screen read, viewed or not", async () => {
    registry.activity.set(ID, { ...registry.activity.get(ID), waiting: false });
    expect((await seen())?.blocked).toBe(true);
    expect(screenOf).not.toHaveBeenCalled();
  });

  it("is over once denied, which only the screen says", async () => {
    noteOtherWrite(ID);
    expect((await seen())?.blocked).toBe(false);
  });

  it("is still waited on when its cursor was only moved, or the screen cannot be read", async () => {
    noteOtherWrite(ID);
    screenOf.mockResolvedValue("   1. Yes\n ❯ 2. Yes, for this folder\n   3. No");
    expect((await seen())?.blocked).toBe(true);
    screenOf.mockResolvedValue(null);
    expect((await seen())?.blocked).toBe(true);
    screenOf.mockRejectedValue(new Error("no tmux"));
    expect((await seen())?.blocked).toBe(true);
  });

  it("stays over when a later read cannot see the screen, until a menu is seen again", async () => {
    noteOtherWrite(ID);
    expect((await seen())?.blocked).toBe(false);
    screenOf.mockResolvedValue(null);
    expect((await seen())?.blocked).toBe(false);
    screenOf.mockResolvedValue("❯ 1. Yes\n  2. No");
    expect((await seen())?.blocked).toBe(true);
  });

  it("reads no tool calls", async () => {
    const callsOf = vi.fn(async () => []);
    await observeSessions({ callsOf, screenOf, asked: async () => [] });
    expect(callsOf).not.toHaveBeenCalled();
  });

  it("is not taken for the one it replaced while the screen was being read", async () => {
    noteOtherWrite(ID);
    screenOf.mockImplementation(async () => {
      hook("PermissionRequest", { toolName: "Bash", toolInput: { command: "rm y" } });
      return "❯ ";
    });
    expect((await seen())?.blocked).toBe(true);
  });
});

describe("a dialog from before a restart", () => {
  const RESTORED = { working: true, dialogs: [{ kind: "question" as const, at: 9, toolUseId: "q1" }] };
  beforeEach(() => {
    registry.activity.set(ID, RESTORED);
    m.held.mockResolvedValue([ID]);
    screenOf.mockReset();
  });

  it("is waited on before anything attaches and after, and answered in its terminal", async () => {
    screenOf.mockResolvedValue("❯ 1. A\n  2. B");
    const waiting = { blocked: true, answerable: false, waitingSinceMs: 9, question: { toolUseId: "q1" } };
    expect(await seen()).toMatchObject(waiting);
    attach(ID);
    expect(await seen()).toMatchObject(waiting);
  });

  it("is over when it was answered while no server was listening", async () => {
    screenOf.mockResolvedValue("Working...\n❯ ");
    expect((await seen())?.blocked).toBe(false);
  });
});

describe("the repository", () => {
  it("is one whatever the case it is spelled in, on a forge known to read it so", async () => {
    attach(ID, { cwd: "/w/known" });
    m.repoForDir.mockResolvedValue({ repo: "Me/App", forge: { host: "github.com", path: "Me/App", kind: "github", webUrl: null } });
    expect((await observe())[0]?.repo).toEqual({ key: "me/app", name: "Me/App" });
  });

  it("is named by its host and path on a forge this app cannot act on, and read once per directory", async () => {
    attach(ID, { cwd: "/w/elsewhere" });
    m.repoForDir.mockClear();
    m.repoForDir.mockResolvedValue({ repo: null, forge: { host: "code.example.org", path: "Team/App", kind: "unknown", webUrl: null } });
    expect((await observe())[0]?.repo).toEqual({ key: "code.example.org/Team/App", name: "code.example.org/Team/App" });
    await observe();
    expect(m.repoForDir).toHaveBeenCalledTimes(1);
  });

  it("lists a session whose agent is not running while its question waits", async () => {
    const asked = {
      id: "q1",
      session: "99999999-2222-4333-8444-555555555555",
      decision: "Which side?",
      background: "New button",
      options: [
        { label: "Left", consequence: "a" },
        { label: "Right", consequence: "b" },
      ],
      recommended: 0,
      reason: "First",
      figure: null,
      askedAtMs: 5,
      attempts: 0,
      status: "open" as const,
    };
    const seen = await observeSessions({ callsOf: async () => [], screenOf, asked: async () => [asked] });
    expect(seen.find(({ session }) => session === asked.session)).toMatchObject({ asked, blocked: false, working: false });
    expect(seen.filter((one) => one.asked !== null)).toHaveLength(1);
  });
});
