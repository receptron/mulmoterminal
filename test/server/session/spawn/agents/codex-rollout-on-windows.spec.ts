// @vitest-environment node
// What the two questions about a rollout ask on Windows, whichever platform the spec runs on.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { platform, asked } = vi.hoisted(() => {
  const real = process.platform;
  Object.defineProperty(process, "platform", { value: "win32" });
  return {
    platform: real,
    asked: {
      panes: vi.fn<(ofAgents?: boolean) => Promise<Map<string, number[]> | null>>(),
      processes: vi.fn<() => Promise<{ pid: number; ppid: number; command: string | null }[] | null>>(),
      codexes: vi.fn<(file: string) => Promise<number[] | null>>(),
      files: vi.fn<(pids: readonly number[], dir: string, filter: string) => Promise<string[] | null>>(),
    },
  };
});
vi.mock("../../../../../server/infra/process/tmux.js", () => ({ tmuxPanePidsBySessionAsync: asked.panes }));
vi.mock("../../../../../server/infra/process/windows-process-list.js", () => ({ listWindowsProcesses: asked.processes }));
vi.mock("../../../../../server/infra/process/windows-open-files.js", () => ({ windowsCodexesWithOpen: asked.codexes, windowsFilesOpenInCodex: asked.files }));
vi.mock("../../../../../server/infra/fs/canonical-path.js", () => ({ canonicalPath: (dir: string) => dir.replace("C:\\link", "D:\\real") }));
const { findOpenCodexRollout, findRolloutOfAgentPane } = await import("../../../../../server/session/spawn/agents/codex-open-rollout-recovery.js");
const { isWrittenByAnother } = await import("../../../../../server/session/spawn/agents/codex-rollout-writer.js");
Object.defineProperty(process, "platform", { value: platform });

const SID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee01";
const ROOT = "C:\\link\\sessions";
const LISTED = `${ROOT}\\2026\\12\\26\\rollout-a.jsonl`;
const OPEN = "D:\\real\\sessions\\2026\\12\\26\\rollout-a.jsonl";
const NONE = new Set<string>();

// As measured on psmux with an npm codex: the pane's cmd, node, codex. The other was started outside.
const [PANE, NODE, OWN, OUTSIDE, HIDDEN] = [9444, 9448, 10012, 10264, 77];
const ROWS = [
  { pid: PANE, ppid: 9712, command: '"cmd.exe" /c codex' },
  { pid: NODE, ppid: PANE, command: "node codex.js" },
  { pid: OWN, ppid: NODE, command: '"C:\\npm\\codex.exe"' },
  { pid: OUTSIDE, ppid: 1, command: '"C:\\npm\\codex.exe"' },
  { pid: HIDDEN, ppid: 1, command: null },
];

beforeEach(() => {
  asked.panes.mockReset().mockResolvedValue(new Map([[SID, [PANE]]]));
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
    expect(asked.files).toHaveBeenCalledWith([PANE, NODE, OWN], "D:\\real\\sessions", "rollout-*.jsonl");
  });

  it("is refused when another cell has it", async () => {
    expect(await findOpenCodexRollout(SID, ROOT, new Set([LISTED]))).toBeNull();
  });

  it("is looked for in the only pane of a session without a terminal, as psmux marks none as the agent's", async () => {
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBe(LISTED);
    expect(asked.panes).toHaveBeenCalledWith();
  });

  it("is not guessed among several panes, and the session is not taken for ended", async () => {
    asked.panes.mockResolvedValue(new Map([[SID, [PANE, 5]]]));
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeNull();
    expect(asked.files).not.toHaveBeenCalled();
  });

  it("tells a session that has ended from a psmux that does not answer", async () => {
    asked.panes.mockResolvedValue(new Map());
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeUndefined();
    asked.panes.mockResolvedValue(null);
    expect(await findRolloutOfAgentPane(SID, ROOT, NONE)).toBeNull();
  });
});

describe("whether another codex writes a rollout", () => {
  // psmux knows no pane as the agent's.
  beforeEach(() => asked.panes.mockImplementation(async (ofAgents) => (ofAgents ? new Map() : new Map([[SID, [PANE]]]))));

  it.each([
    { whose: "the session's own", codexes: [OWN], another: false },
    { whose: "one started outside", codexes: [OUTSIDE], another: true },
    { whose: "nobody", codexes: [], another: false },
    { whose: "one that could not be asked for", codexes: null, another: false },
    { whose: "one whose command may not be read", codexes: [HIDDEN], another: false },
  ])("answers $another for $whose", async ({ codexes, another }) => {
    asked.codexes.mockResolvedValue(codexes);
    expect(await isWrittenByAnother(SID, { tmux: true, term: { pid: 1 } }, LISTED)).toBe(another);
    expect(asked.codexes).toHaveBeenCalledWith(LISTED);
  });
});
