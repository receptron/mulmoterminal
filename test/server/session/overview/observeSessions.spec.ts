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
const observe = (calls: TimedCall[] = []) => observeSessions(async () => calls);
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

describe("a permission request under a subagent's hooks", () => {
  const bash: TimedCall = { toolUseId: "b1", toolName: "Bash", toolInput: { command: "ls" }, status: "running", at: 70 };
  beforeEach(() => {
    attach(ID);
    registry.permissionAsks.set(ID, { toolName: "Bash", toolInput: { command: "ls" } });
    registry.lastHookEvent.set(ID, "PreToolUse");
    watchOtherWrites(ID, PERMISSION_DIALOG);
  });
  afterEach(() => registry.permissionAsks.delete(ID));

  it("is still waited on", async () => {
    expect((await observe([bash]))[0]).toMatchObject({ blocked: true, question: null, waitingSinceMs: 70 });
  });

  it("is not once something was typed into it: a denial sends no hook", async () => {
    noteOtherWrite(ID);
    expect((await observe([bash]))[0]).toMatchObject({ blocked: false });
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
