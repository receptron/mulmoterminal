// @vitest-environment node
// What the two questions about a rollout ask on Windows, whichever platform the spec runs on.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const { platform, asked } = vi.hoisted(() => {
  const real = process.platform;
  Object.defineProperty(process, "platform", { value: "win32" });
  return {
    platform: real,
    asked: {
      panes: vi.fn<() => Promise<Map<string, number[]> | null>>(),
      hasSession: vi.fn<(id: string) => Promise<boolean>>(),
      processes:
        vi.fn<
          (
            roots: readonly number[],
            knownAtMs: number,
          ) => Promise<{ pid: number; ppid: number; image: string; command: string | null; startedMs: number }[] | "ended" | null>
        >(),
      codexes: vi.fn<(file: string) => Promise<number[] | null>>(),
      files: vi.fn<(pids: readonly number[], startedByMs: number, dir: string, filter: string) => Promise<string[] | null>>(),
    },
  };
});
vi.mock("../../../../../server/infra/process/tmux.js", () => ({
  psmuxFirstPanePidsAsync: asked.panes,
  tmuxHasSessionAsync: asked.hasSession,
  tmuxPanePidsBySessionAsync: vi.fn(),
}));
vi.mock("../../../../../server/infra/process/windows-process-list.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listWindowsProcesses: asked.processes,
}));
vi.mock("../../../../../server/infra/process/windows-open-files.js", () => ({ windowsCodexesWithOpen: asked.codexes, windowsFilesOpenInCodex: asked.files }));
vi.mock("../../../../../server/infra/fs/canonical-path.js", () => ({ canonicalPath: (dir: string) => dir.replace("C:\\link", "D:\\real") }));
const { findOpenCodexRollout, findRolloutOfAgentPane } = await import("../../../../../server/session/spawn/agents/codex-open-rollout-recovery.js");
const { watchForCodexSession } = await import("../../../../../server/agents/codex/codex-session.js");
const { codexClaimsOf, noteOwnCodexRollout } = await import("../../../../../server/session/codex-rollout-claims.js");
const { claimedCodexRollouts: claimed } = await import("../../../../../server/session/registry.js");
const { isWrittenByAnother } = await import("../../../../../server/session/spawn/agents/codex-rollout-writer.js");
Object.defineProperty(process, "platform", { value: platform });

const SID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee01";
const ROOT = "C:\\link\\sessions";
const LISTED = `${ROOT}\\2026\\12\\26\\rollout-a.jsonl`;
const OPEN = "D:\\real\\sessions\\2026\\12\\26\\rollout-a.jsonl";
const NONE = new Set<string>();

// As measured on psmux with an npm codex: the pane's cmd, node, codex. The other was started outside.
const [PANE, NODE, OWN, OUTSIDE, HIDDEN] = [9444, 9448, 10012, 10264, 77];
const IMAGES = new Map([
  [PANE, "cmd.exe"],
  [NODE, "node.exe"],
]);
const ROWS = [
  { pid: PANE, ppid: 9712, command: '"cmd.exe" /c codex' },
  { pid: NODE, ppid: PANE, command: "node codex.js" },
  { pid: OWN, ppid: NODE, command: '"C:\\npm\\codex.exe"' },
  { pid: OUTSIDE, ppid: 1, command: '"C:\\npm\\codex.exe"' },
  { pid: HIDDEN, ppid: 1, command: null },
].map((row) => ({ ...row, image: IMAGES.get(row.pid) ?? "codex.exe", startedMs: 1 }));

beforeEach(() => {
  asked.panes.mockReset().mockResolvedValue(new Map([[SID, [PANE]]]));
  asked.hasSession.mockReset().mockResolvedValue(false);
  asked.processes.mockReset().mockResolvedValue(ROWS);
  asked.files.mockReset().mockResolvedValue([OPEN]);
  asked.codexes.mockReset();
});
afterAll(() => {
  Object.defineProperty(process, "platform", { value: platform });
});

describe("the rollout that a session's codex has open", () => {
  it("is asked for under the resolved root, of the pane's processes, and spelled as the root is listed", async () => {
    expect(await findOpenCodexRollout(SID, ROOT, NONE)).toBe(LISTED);
    expect(asked.files).toHaveBeenCalledWith([PANE, NODE, OWN], expect.any(Number), "D:\\real\\sessions", "rollout-*.jsonl");
  });

  it("is not asked of a codex that the session's own has started", async () => {
    asked.processes.mockResolvedValue([...ROWS, { pid: 500, ppid: OWN, image: "codex.exe", command: "codex exec hi", startedMs: 1 }]);
    await findOpenCodexRollout(SID, ROOT, NONE);
    expect(asked.files.mock.calls[0]?.[0]).toEqual([PANE, NODE, OWN]);
  });

  it.each([findOpenCodexRollout, findRolloutOfAgentPane])("is not asked of one started below a codex of another name (%o)", async (find) => {
    asked.processes.mockResolvedValue([
      { pid: PANE, ppid: 0, image: "cmd.exe", command: null, startedMs: 1 },
      { pid: NODE, ppid: PANE, image: "agent.v2.exe", command: null, startedMs: 1 },
      { pid: OWN, ppid: NODE, image: "codex.exe", command: "codex exec hi", startedMs: 1 },
    ]);
    await find(SID, ROOT, NONE);
    expect(asked.files.mock.calls[0]?.[0]).toEqual([PANE, NODE]);
  });

  it("is refused when another cell has it", async () => {
    expect(await findOpenCodexRollout(SID, ROOT, new Set([LISTED]))).toBeNull();
  });

  it("is looked for in the pane that the agent was started in, with and without a terminal", async () => {
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBe(LISTED);
  });

  it("is asked of processes that ran before the pane was asked for, as Windows soon gives a number again", async () => {
    const before = Date.now();
    asked.panes.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return new Map([[SID, [PANE]]]);
    });
    await findOpenCodexRollout(SID, ROOT, NONE);
    const startedBy = asked.files.mock.calls[0]?.[1] ?? 0;
    expect(startedBy).toBeGreaterThanOrEqual(before);
    expect(startedBy).toBeLessThan(Date.now() - 10);
    expect(asked.processes).toHaveBeenCalledWith([PANE], startedBy);
  });

  it("tells a session that has ended from a psmux that does not answer", async () => {
    asked.panes.mockResolvedValue(new Map());
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeUndefined();
    asked.panes.mockResolvedValue(new Map([[SID, []]]));
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeUndefined();
    asked.panes.mockResolvedValue(null);
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeNull();
  });

  it("does not take a session that psmux left out of its listing for one that has ended", async () => {
    asked.panes.mockResolvedValue(new Map([["another", [1]]]));
    asked.hasSession.mockResolvedValue(true);
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeNull();
    expect(asked.hasSession).toHaveBeenCalledWith(SID);
    asked.panes.mockResolvedValue(new Map([[SID, []]]));
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeUndefined();
  });

  it("tells an agent that ended after its pane was listed from processes that could not be listed", async () => {
    asked.processes.mockResolvedValue("ended");
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeUndefined();
    expect(await findOpenCodexRollout(SID, ROOT, NONE)).toBeNull();
    asked.processes.mockResolvedValue(null);
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeNull();
  });
});

describe("whether another codex writes a rollout", () => {
  it.each([
    { whose: "the session's own", codexes: [OWN], another: false },
    { whose: "one started outside", codexes: [OUTSIDE], another: true },
    { whose: "nobody, while the session's own runs", codexes: [], another: true },
    { whose: "one that has gone, while the session's own runs", codexes: [4242], another: true },
    { whose: "one that has gone, beside the session's own", codexes: [4242, OWN], another: null },
    { whose: "the session's own and one started outside, of which one may only read", codexes: [OWN, OUTSIDE], another: null },
    { whose: "one that could not be asked for", codexes: null, another: null },
    { whose: "one whose command may not be read", codexes: [HIDDEN], another: null },
  ])("answers $another for $whose", async ({ codexes, another }) => {
    asked.codexes.mockResolvedValue(codexes);
    expect(await isWrittenByAnother(SID, { tmux: true, term: { pid: 1 } }, LISTED)).toBe(another);
    expect(asked.codexes).toHaveBeenCalledWith(LISTED);
  });

  it.each([{ codexes: [] }, { codexes: [4242] }])("is not told while the session's own codex cannot be named ($codexes)", async ({ codexes }) => {
    asked.codexes.mockResolvedValue(codexes);
    const agent = { pid: OWN, ppid: PANE, image: "agent.exe", command: null, startedMs: 1 };
    asked.processes.mockResolvedValue([ROWS[0], agent, { pid: 500, ppid: OWN, image: "codex.exe", command: "codex exec hi", startedMs: 1 }]);
    expect(await isWrittenByAnother(SID, { tmux: true, term: { pid: 1 } }, LISTED)).toBeNull();
  });

  it("goes by the moment before the question, not by when it was answered", async () => {
    let startedMs = 0;
    asked.codexes.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      startedMs = Date.now();
      return [OUTSIDE];
    });
    asked.processes.mockImplementation(async () => ROWS.map((row) => (row.image === "codex.exe" ? { ...row, startedMs } : row)));
    expect(await isWrittenByAnother(SID, { tmux: true, term: { pid: 1 } }, LISTED)).toBeNull();
  });

  describe("of two cells that wait for the same new rollout", () => {
    const ID = "11723809-6245-4649-a089-d243228ab19b";
    let root = "";
    let file = "";
    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), "mt-codex-two-"));
      const now = new Date();
      const day = path.join(root, String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0"));
      mkdirSync(day, { recursive: true });
      file = path.join(day, `rollout-${ID}.jsonl`);
      writeFileSync(file, `${JSON.stringify({ type: "session_meta", payload: { id: ID, cwd: "/work", source: "cli" } })}\n`);
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    const watch = (sessionId: string, terminal: { tmux: boolean; term: { pid: number } }, isCancelled = () => false) =>
      watchForCodexSession(root, new Set(), {
        pollMs: 5,
        maxWaitMs: 100,
        cwd: "/work",
        claimed: codexClaimsOf(sessionId),
        isCancelled,
        noteOwn: (own) => noteOwnCodexRollout(sessionId, own),
        isAnothers: (candidate) => isWrittenByAnother(sessionId, terminal, candidate),
      });
    beforeEach(() => claimed.clear());

    it("leaves none to the other when the one that wrote it closes", async () => {
      let closed = false;
      const withoutWriter = ROWS.filter((row) => row.pid !== OUTSIDE);
      asked.codexes.mockImplementation(async () => (closed ? [] : [OUTSIDE]));
      asked.processes.mockImplementation(async ([pid]) => {
        closed = true;
        return pid === OUTSIDE ? "ended" : withoutWriter;
      });
      const writer = watch("writer", { tmux: false, term: { pid: OUTSIDE } }, () => closed);
      expect(await Promise.all([writer, watch(SID, { tmux: false, term: { pid: PANE } })])).toEqual([null, null]);
      expect(claimed.size).toBe(0);
    });

    it("gives it to the one that wrote it when the other's codex has ended beside a pane that goes on", async () => {
      let otherIsDone = false;
      const isOtherDone = () => otherIsDone;
      asked.codexes.mockResolvedValue([OWN]);
      asked.panes.mockResolvedValue(
        new Map([
          [SID, [PANE]],
          ["other", []],
        ]),
      );
      asked.processes.mockImplementation(async (roots) => {
        if (roots.length === 0) return "ended";
        await vi.waitUntil(isOtherDone, { interval: 1 });
        return ROWS;
      });
      const writer = watch(SID, { tmux: true, term: { pid: 1 } });
      const other = watch("other", { tmux: true, term: { pid: 2 } }).finally(() => (otherIsDone = true));
      expect((await writer)?.file).toBe(file);
      expect(await other).toBeNull();
      expect([...claimed]).toEqual([file]);
    });

    const OTHER_PANE = 9500;
    const OTHER = { tmux: false, term: { pid: OTHER_PANE } };
    const WITH_OTHER = [...ROWS, { pid: OTHER_PANE, ppid: 1, image: "cmd.exe", command: "cmd", startedMs: 1 }];
    /** Answers once the session of that root has been told all that it asks for. */
    const answersAfter = async <T>(root: number | undefined, answer: T): Promise<T> => {
      await vi.waitUntil(() => asked.processes.mock.calls.some(([[pid]]) => pid === root), { interval: 1 });
      await new Promise((resolve) => setTimeout(resolve, 5));
      return answer;
    };

    it.each([
      { what: "who has it open", holders: null, processes: WITH_OTHER },
      { what: "which processes run", holders: [OWN], processes: null },
    ])("gives it to the one that wrote it when the other, asking later, is not told $what", async ({ holders, processes }) => {
      asked.codexes.mockResolvedValue(holders).mockResolvedValueOnce([OWN]);
      asked.processes.mockImplementation(async ([pid]) => (pid === PANE ? answersAfter(OTHER_PANE, ROWS) : processes));
      const writer = watch(SID, { tmux: false, term: { pid: PANE } });
      await vi.waitUntil(() => asked.processes.mock.calls.length > 0, { interval: 1 });
      const other = watch("other", OTHER);
      expect((await writer)?.file).toBe(file);
      expect(await other).toBeNull();
      expect([...claimed]).toEqual([file]);
    });

    it("gives it to the one that wrote it when the other, asking first, has ended and is not told who has it open", async () => {
      asked.codexes.mockResolvedValue([OWN]).mockResolvedValueOnce(null);
      asked.panes.mockResolvedValue(
        new Map([
          [SID, [PANE]],
          ["other", []],
        ]),
      );
      asked.processes.mockImplementation(async (roots) => (roots.length === 0 ? "ended" : answersAfter(undefined, ROWS)));
      const other = watch("other", { tmux: true, term: { pid: 2 } });
      await vi.waitUntil(() => asked.codexes.mock.calls.length > 0, { interval: 1 });
      const writer = watch(SID, { tmux: true, term: { pid: 1 } });
      expect((await writer)?.file).toBe(file);
      expect(await other).toBeNull();
    });

    it("keeps it for the one that wrote it when that loses its terminal while it asks", async () => {
      let isLost = false;
      asked.codexes.mockResolvedValue(null).mockResolvedValueOnce([OWN]);
      asked.processes.mockImplementation(async ([pid]) => (pid === PANE ? answersAfter(OTHER_PANE, ROWS) : WITH_OTHER));
      const writer = watch(SID, { tmux: false, term: { pid: PANE } }, () => isLost);
      await vi.waitUntil(() => asked.processes.mock.calls.length > 0, { interval: 1 });
      const other = watch("other", OTHER);
      isLost = true;
      expect(await Promise.all([writer, other])).toEqual([null, null]);
      expect([...claimed]).toEqual([file]);
      expect((await watch(SID, { tmux: false, term: { pid: PANE } }))?.file).toBe(file);
    });

    it("gives it to the one that asked first when both have it open, as one of them only reads", async () => {
      asked.codexes.mockResolvedValue([OWN, OUTSIDE]);
      asked.processes.mockImplementation(async ([pid]) => (pid === PANE ? answersAfter(OUTSIDE, ROWS) : ROWS));
      const writer = watch(SID, { tmux: false, term: { pid: PANE } });
      await vi.waitUntil(() => asked.processes.mock.calls.length > 0, { interval: 1 });
      const reader = watch("other", { tmux: false, term: { pid: OUTSIDE } });
      expect((await writer)?.file).toBe(file);
      expect(await reader).toBeNull();
    });

    it("gives it to the one that asked first when neither is told", async () => {
      asked.codexes.mockResolvedValue(null).mockImplementationOnce(() => answersAfter(OTHER_PANE, null));
      const first = watch(SID, { tmux: false, term: { pid: PANE } });
      await vi.waitUntil(() => asked.codexes.mock.calls.length > 0, { interval: 1 });
      const second = watch("other", OTHER);
      expect((await first)?.file).toBe(file);
      expect(await second).toBeNull();
    });
  });

  it("is not told of a process that got its number after the question", async () => {
    asked.codexes.mockResolvedValue([OUTSIDE]);
    asked.processes.mockResolvedValue(ROWS.map((row) => ({ ...row, startedMs: Date.now() + 60_000 })));
    expect(await isWrittenByAnother(SID, { tmux: true, term: { pid: 1 } }, LISTED)).toBeNull();
  });

  it("is not told when psmux does not know the session, and asks it once", async () => {
    asked.codexes.mockResolvedValue([OUTSIDE]);
    asked.panes.mockResolvedValue(new Map());
    expect(await isWrittenByAnother(SID, { tmux: true, term: { pid: 1 } }, LISTED)).toBeNull();
    expect(asked.panes).toHaveBeenCalledTimes(1);
    expect(asked.processes).not.toHaveBeenCalled();
  });

  it("asks for the processes by the session's own root, known when the question began", async () => {
    asked.codexes.mockResolvedValue([OUTSIDE]);
    const before = Date.now();
    await isWrittenByAnother(SID, { tmux: false, term: { pid: PANE } }, LISTED);
    expect(asked.processes).toHaveBeenCalledWith([PANE], expect.any(Number));
    expect(asked.processes.mock.calls[0]?.[1]).toBeGreaterThanOrEqual(before);
  });
});
