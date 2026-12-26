// @vitest-environment node
// Whose a new rollout is, from the process that writes it (#4345). True only when it is known to be another's.
import { describe, it, expect, vi } from "vitest";
import * as openFiles from "../../../../../server/infra/process/open-files.js";
import * as processList from "../../../../../server/infra/process/process-list.js";
import { isWrittenByAnother, type WriterProbe } from "../../../../../server/session/spawn/agents/codex-rollout-writer.js";

vi.mock("../../../../../server/infra/process/tmux.js", () => ({ tmuxPanePidsBySessionAsync: vi.fn() }));

const SID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee01";
const FILE = "/home/.codex/sessions/2026/12/25/rollout-a.jsonl";
const AGENT_PANE = 100;
const OWN_CODEX = 102;
const OTHER_PANE = 150;
const BESIDE_CODEX = 151;
const OUTSIDE_CODEX = 200;
const SHARED_SERVER = 300;
const EDITORS_SERVER = 400;

const row = (pid: number, ppid: number, command: string) => ({ pid, ppid, command, cpuSeconds: 0, rssKb: 0, elapsedSeconds: 0, startedAt: "" });
const ROWS = [
  row(AGENT_PANE, 1, "/bin/sh -c recorder"),
  row(OWN_CODEX, AGENT_PANE, "codex"),
  row(OTHER_PANE, 1, "-zsh"),
  row(BESIDE_CODEX, OTHER_PANE, "codex"),
  row(OUTSIDE_CODEX, 1, "codex exec review"),
  row(SHARED_SERVER, 1, "/opt/codex/bin/codex app-server --listen unix://"),
  row(EDITORS_SERVER, 1, "/ext/bin/codex app-server"),
];

const probeWith = (writers: number[] | null, overrides: Partial<WriterProbe> = {}): WriterProbe => ({
  writers: async () => writers,
  listProcesses: async () => ROWS,
  tellsOwnCodex: false,
  panePids: async (ofAgents) => new Map([[SID, ofAgents ? [AGENT_PANE] : [AGENT_PANE, OTHER_PANE]]]),
  ...overrides,
});
const inTmux = { tmux: true, term: { pid: 9 } };
const ask = (probe: WriterProbe, terminal = inTmux) => isWrittenByAnother(SID, terminal, FILE, probe);

describe("isWrittenByAnother", () => {
  it.each([
    { whose: "the session's own agent", writers: [OWN_CODEX], another: false },
    { whose: "a codex started outside", writers: [OUTSIDE_CODEX], another: true },
    { whose: "a codex in another pane of the session", writers: [BESIDE_CODEX], another: true },
    { whose: "two others", writers: [OUTSIDE_CODEX, BESIDE_CODEX], another: true },
    { whose: "the session's own and another", writers: [OUTSIDE_CODEX, OWN_CODEX], another: false },
    { whose: "the server that every codex shares", writers: [SHARED_SERVER], another: false },
    { whose: "the shared server and another", writers: [SHARED_SERVER, OUTSIDE_CODEX], another: false },
    { whose: "a server that an editor started for itself", writers: [EDITORS_SERVER], another: true },
    { whose: "nobody that lsof could name", writers: null, another: false },
    { whose: "nobody", writers: [], another: false },
    { whose: "a process that has ended since", writers: [999], another: false },
    { whose: "another and a process that has ended since", writers: [OUTSIDE_CODEX, 999], another: false },
  ])("answers $another for a rollout written by $whose", async ({ writers, another }) => {
    expect(await ask(probeWith(writers))).toBe(another);
  });

  it.each([
    { command: "/opt/my tools/codex app-server --listen unix:// --managed-daemon", shared: true },
    { command: "codex app-server --analytics --listen=unix://", shared: true },
    { command: "codex -c model=x --no-color app-server --listen unix://", shared: true },
    { command: "codex --enable multi_agent app-server --listen unix://", shared: true },
    { command: "codex --an-option-we-do-not-know value app-server --listen ws://127.0.0.1:1", shared: true },
    { command: "codex app-server --listen stdio://", shared: false },
    { command: "codex app-server --listen=stdio://", shared: false },
    { command: "codex app-server --stdio", shared: false },
    { command: "codex app-server --listen", shared: false },
    { command: "codex -- app-server --listen unix://", shared: false },
    { command: "/opt/codex-aarch64-apple-darwin exec explain app-server --listen unix://", shared: false },
    { command: "/opt/other-name --listen unix://", shared: false },
    { command: "codex", shared: false },
    { command: "codex --listen=unix://", shared: false },
    { command: "codex app-server daemon pid-update-loop", shared: false },
    { command: "codex app-server --listener x", shared: false },
    { command: "codex exec explain app-server --listen unix://", shared: false },
    { command: "codex review app-server --listen unix://", shared: false },
    { command: 'codex -c model = "gpt-5" app-server --listen unix://', shared: true },
    { command: "/opt/my codex files/codex app-server --listen unix://", shared: true },
    { command: "codex -c developer_instructions=Use codex for reviews app-server --listen ws://127.0.0.1:1", shared: true },
    { command: "codex -c developer_instructions=a -- b app-server --listen unix://", shared: true },
    { command: "/opt/codex-aarch64-apple-darwin -c x=Use codex for reviews app-server --listen unix://", shared: true },
    { command: "/opt/codex test app-server builds/codex app-server --listen unix://", shared: true },
    { command: "/opt/other-name -c x=Use codex for reviews app-server --listen unix://", shared: true },
    { command: "/opt/other-name app-server --listen unix://", shared: true },
    { command: "/opt/codex-aarch64-apple-darwin app-server --listen unix://", shared: true },
    // Not that server, but not clearly another command either.
    { command: "codex exec run codex app-server --listen unix://", shared: true },
    { command: "codex --search exec explain app-server --listen unix://", shared: true },
    { command: "codex explain app-server --listen unix://", shared: false },
  ])("takes `$command` for a shared server: $shared", async ({ command, shared }) => {
    const listProcesses = async () => [row(OUTSIDE_CODEX, 1, command)];
    expect(await ask(probeWith([OUTSIDE_CODEX], { listProcesses }))).toBe(!shared);
  });

  it.each([{ writers: null }, { writers: [] }])("lists no processes and no panes when there is no writer to look for ($writers)", async ({ writers }) => {
    const listProcesses = vi.fn(async () => ROWS);
    const panePids = vi.fn(async () => new Map([[SID, [AGENT_PANE]]]));
    await ask(probeWith(writers, { listProcesses, panePids }));
    expect(listProcesses).not.toHaveBeenCalled();
    expect(panePids).not.toHaveBeenCalled();
  });

  it("goes by every pane of a session whose agent has none marked as its own", async () => {
    const panePids: WriterProbe["panePids"] = async (ofAgents) => (ofAgents ? new Map() : new Map([[SID, [OTHER_PANE]]]));
    expect(await ask(probeWith([BESIDE_CODEX], { panePids }))).toBe(false);
    expect(await ask(probeWith([OUTSIDE_CODEX], { panePids }))).toBe(true);
  });

  it.each([
    { what: "tmux does not answer", overrides: { panePids: async () => null } },
    { what: "tmux does not list the session", overrides: { panePids: async () => new Map() } },
    { what: "the processes cannot be listed", overrides: { listProcesses: async () => null } },
  ])("does not say it is another's when $what", async ({ overrides }) => {
    expect(await ask(probeWith([OUTSIDE_CODEX], overrides))).toBe(false);
  });

  it("goes by the terminal's own process where there is no tmux", async () => {
    const panePids = vi.fn(async () => null);
    const direct = { tmux: false, term: { pid: AGENT_PANE } };
    expect(await ask(probeWith([OWN_CODEX], { panePids }), direct)).toBe(false);
    expect(await ask(probeWith([OUTSIDE_CODEX], { panePids }), direct)).toBe(true);
    expect(panePids).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === "win32")("asks lsof and ps on macOS and Linux", async () => {
    const writers = vi.spyOn(openFiles, "writersOf").mockResolvedValue([OUTSIDE_CODEX]);
    const listed = vi.spyOn(processList, "listProcessDetails").mockResolvedValue(ROWS);
    expect(await isWrittenByAnother(SID, { tmux: false, term: { pid: AGENT_PANE } }, FILE)).toBe(true);
    expect(writers).toHaveBeenCalledWith(FILE);
    expect(listed).toHaveBeenCalledWith();
    vi.restoreAllMocks();
  });

  it("lists the processes without waiting for the panes, as a writer that ends meanwhile would be missing", async () => {
    let writerRuns = true;
    const listProcesses = async () => (writerRuns ? ROWS : ROWS.filter((row) => row.pid !== OUTSIDE_CODEX));
    const panePids = async () => {
      await new Promise((resolve) => setImmediate(resolve));
      writerRuns = false;
      return new Map([[SID, [AGENT_PANE]]]);
    };
    expect(await isWrittenByAnother(SID, { tmux: true, term: { pid: 1 } }, FILE, probeWith([OUTSIDE_CODEX], { listProcesses, panePids }))).toBe(true);
  });
});
