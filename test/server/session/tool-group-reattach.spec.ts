// @vitest-environment node
//
// A session's learned tool groups must survive a REATTACH.
//
// spawnClaudePty is both paths: a genuinely new claude, and the one ws-routes comes back through
// after the server restarts while the tmux session (and its claude) kept running. The reset exists
// for the first — a new process reads the user's MCP config now, so what the id learned under an
// older one is stale. On the second nothing is re-read, and an MCP client that connected once will
// not connect again: resetting there drops a capability with no way left to relearn it, and the
// panel then reports "Canvas is not enabled for this session" on a cell that is still drawing.
//
// That is exactly what session-tool-groups.ts persists the log for, and the unconditional reset
// was undoing it on every server restart.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

const ID = "11111111-2222-4333-8444-555555555555";

let reattaching = false;
// What the spawn itself did, when it differs from the probe taken before it (the session ended, or
// appeared, in between). Null: the same answer as the probe.
let spawnReattaches: boolean | null = null;
let spawnThrows = false;
let transcriptOnDisk = false;
const resetSessionToolGroups = vi.fn();

// Hooks so the ORDER of probe / reset / spawn can be asserted, not just their arguments.
let probed = () => {};
let spawned = () => {};

vi.mock("../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: () => {
    spawned();
    if (spawnThrows) throw new Error("spawn failed");
    return { term: fakeTerm(), tmux: true, reattached: spawnReattaches ?? reattaching };
  },
  ptyWouldReattach: () => {
    probed();
    return reattaching;
  },
}));

vi.mock("../../../server/session/activity/dialog-record.js", () => ({ endDialogsOfOldProcess: () => undefined }));
vi.mock("../../../server/session/activity/turn-leftovers.js", () => ({ endLeftoversOfOldProcess: () => undefined }));
vi.mock("../../../server/session/activity/finished-while-down.js", () => ({ settleFinishedClaudeTurn: async () => undefined }));
vi.mock("../../../server/session/registry.js", () => ({
  knownSessions: new Map(),
  launchChoices: new Map(),
  // The Agent Picker's custom agents (#1414). Empty: this spec starts plain claude, and the
  // spawn asks this map on every start to see which wrapper the session began under.
  customAgentSessions: new Map(),
  guiGroupRestriction: () => null,
  rememberGuiGroupRestriction: vi.fn(),
  ptys: new Map(),
  // Every claude spawn registers itself as reporting its own tool calls (the MCP broker reads this
  // to decide it must NOT record them a second time — see mcp/gui-call-history.ts).
  hookedSessions: new Set(),
  resetSessionToolGroups: (id: string) => resetSessionToolGroups(id),
  // Answered, not exercised: this spec is about the reattach PROBE and its ordering. What the claim
  // records is pinned in full-gui-claim.spec.ts. It shares this function's last probe rather than
  // taking its own — which is the invariant the ordering test below exists for, and which another
  // `ptyWouldReattach` call inside the claim would break.
  claimFullGuiMcp: () => true,
  // Reached only by a spawn that throws, which releases the claim it took.
  releaseAllToolsSession: vi.fn(),
}));

// The transcript check decides --resume; answered here so it never touches the real disk.
vi.mock("../../../server/session/session-reads.js", () => ({ sessionExistsOnDisk: () => transcriptOnDisk }));
// Rotation asks the reattach question once more of its own (#2919). Held off here so this spec counts
// only the spawn's own probe, whatever the developer running it has in their config.json.
vi.mock("../../../server/config/config-routes.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/config/config-routes")>()),
  getTokenRotation: () => ({ enabled: false, includeDefaultLogin: true, tokens: [] }),
}));

const fakeTerm = () => ({ pid: 1, onData: vi.fn(), onExit: vi.fn(), write: vi.fn(), kill: vi.fn(), resize: vi.fn() });

const { createClaudeSpawner } = await import("../../../server/session/spawn/agents/spawn-claude.js");
const { cleanupSessionSettings } = await import("../../../server/session/session-settings.js");
const { registerCompletionHook, registerClaudeCompletionHook, runCompletionHook, registeredTurnOwnership, unregisterCompletionHook } =
  await import("../../../server/session/activity/completion-hooks.js");

const deps = {
  claudeBin: "claude",
  codexBin: "codex",
  codexModel: null,
  antigravityBin: "agy",
  antigravityModel: null,
  grokBin: "grok",
  grokModel: null,
  museBin: "muse",
  museModel: null,
  copilotBin: "copilot",
  cursorBin: "cursor-agent",
  cursorModel: null,
  copilotModel: null,
  permissionMode: "default",
  guiMcpTools: "mcp__mulmoterminal-gui",
  gridMcpTools: "mcp__mulmoterminal-render__presentHtml",
  outputBufferLimit: 1000,
  hookSettingsJson: () => "{}",
  mcpConfigJson: () => "{}",
  reap: vi.fn(),
  setWorking: vi.fn(),
  setWaiting: vi.fn(),
  raiseDialog: vi.fn(),
  setBackground: vi.fn(),
  uiPort: "3000",
  publishSessionCreated: vi.fn(),
  publishActivity: vi.fn(),
  publishPromptSubmitted: vi.fn(),
};

// `ws` is null throughout: every case here spawns headless, and the socket was only ever passed
// to reach the sandbox branch, which is gone.
const spawn = (options: Record<string, unknown>, resume: string | null = null) => createClaudeSpawner(deps).spawnClaudePty(ID, resume, null, options);

beforeEach(() => {
  resetSessionToolGroups.mockReset();
  reattaching = false;
  spawnReattaches = null;
  spawnThrows = false;
  transcriptOnDisk = false;
  probed = () => {};
  spawned = () => {};
});

// On Windows each spawn here writes files.
afterEach(() => cleanupSessionSettings(ID));

describe("spawnClaudePty and the tool-group reset", () => {
  it("resets when a new claude process is about to start", () => {
    spawn({ cwd: process.cwd(), attachGuiMcp: false });
    expect(resetSessionToolGroups).toHaveBeenCalledWith(ID);
  });

  // The regression: the server restarted, the pty map is empty, but tmux still holds the SAME
  // claude. Nothing re-reads the MCP config, so nothing can be relearned.
  it("does NOT reset when reattaching to a surviving process", () => {
    reattaching = true;
    spawn({ cwd: process.cwd(), attachGuiMcp: false });
    expect(resetSessionToolGroups).not.toHaveBeenCalled();
  });

  // The probe's answer expires the moment the tmux session ends, so it is taken one statement
  // before the spawn rather than up with the other decisions — the provider resolution, the git
  // probes and the settings file all sit between, and each is time the session can end in.
  it("asks immediately before spawning, not before the rest of the setup", () => {
    const order: string[] = [];
    resetSessionToolGroups.mockImplementation(() => order.push("reset"));
    probed = () => order.push("probe");
    spawned = () => order.push("spawn");
    spawn({ cwd: process.cwd(), attachGuiMcp: false });
    // One before them only names the files, where there are any (Windows).
    expect(order.slice(-3)).toEqual(["probe", "reset", "spawn"]);
  });
});

// A scheduled run waits for its session's first Stop. If its process ended without one and the
// conversation is resumed, the new process posts under the same id: its first Stop must not be
// recorded as the run's success (#4057). A reattach is the run's own process, so it still reports.
describe("spawnClaudePty and a scheduled run still waiting under the id", () => {
  const outcomes: boolean[] = [];
  const waitingRun = () => registerCompletionHook(ID, ({ didError }) => void outcomes.push(didError), "stop-hook", undefined, { endsWithProcess: true });
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  beforeEach(() => {
    outcomes.length = 0;
    unregisterCompletionHook(ID);
  });

  const headless = { cwd: process.cwd(), attachGuiMcp: false };

  // The verified case: the transcript is on disk, so the reopen resumes it under the same id.
  it("files the run as failed when its conversation is resumed in a new process, before that process can post", async () => {
    waitingRun();
    transcriptOnDisk = true;
    spawn(headless, ID);
    expect(registeredTurnOwnership(ID, undefined)).toBeUndefined();
    await runCompletionHook(ID, { didError: false }, "stop-hook");
    await settle();
    expect(outcomes).toEqual([true]);
  });

  it("files the run as failed when a new process starts without a transcript to resume", async () => {
    waitingRun();
    spawn(headless, ID);
    await runCompletionHook(ID, { didError: false }, "stop-hook");
    await settle();
    expect(outcomes).toEqual([true]);
  });

  it("leaves the run waiting when the spawn reattaches to its own process", async () => {
    waitingRun();
    reattaching = true;
    transcriptOnDisk = true;
    spawn(headless, ID);
    await runCompletionHook(ID, { didError: false }, "stop-hook");
    expect(outcomes).toEqual([false]);
  });

  // The probe saw the session, it ended, and the spawn started a new process after all.
  it("goes by what the spawn did when the session ended after the probe", async () => {
    waitingRun();
    reattaching = true;
    spawnReattaches = false;
    spawn(headless, ID);
    await runCompletionHook(ID, { didError: false }, "stop-hook");
    await settle();
    expect(outcomes).toEqual([true]);
  });

  it("goes by what the spawn did when it attached to the run's process after all", async () => {
    waitingRun();
    spawnReattaches = true;
    spawn(headless, ID);
    await runCompletionHook(ID, { didError: false }, "stop-hook");
    expect(outcomes).toEqual([false]);
  });

  it("leaves the run waiting when the spawn fails", async () => {
    waitingRun();
    spawnThrows = true;
    expect(() => spawn(headless, ID)).toThrow("spawn failed");
    await settle();
    expect(registeredTurnOwnership(ID, undefined)).toBe(true);
  });

  // A scheduled run registers its hook after its own first spawn, so that spawn files nothing.
  it("lets the run's own first spawn report its outcome", async () => {
    spawn(headless);
    waitingRun();
    await settle();
    await runCompletionHook(ID, { didError: false }, "stop-hook");
    expect(outcomes).toEqual([false]);
  });

  it("leaves alone a hook that does not end with its process", async () => {
    registerClaudeCompletionHook(ID, ({ didError }) => void outcomes.push(didError));
    spawn(headless);
    await settle();
    await runCompletionHook(ID, { didError: false }, "stop-hook");
    expect(outcomes).toEqual([false]);
  });
});
