// @vitest-environment node
//
// Which spawns take a rotation token, and what a reattach writes (#2919, #4243). The choice itself is
// token-choice.spec.ts and the eligibility rule session-credential.spec.ts; this pins the spawn
// path that connects them — including that a reattach never re-chooses.
import { describe, it, expect, vi, afterEach, beforeEach, onTestFinished } from "vitest";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CLAUDE_CWD } from "../../../../server/config/env.js";
import { cleanupSessionSettings } from "../../../../server/session/session-settings.js";
import type { TokenAssignment } from "../../../../server/agents/token/token-assignment.js";

let reattach = false;
let attachFails = false;
/** Once this session has a file the answer is the other one: the agent has ended, or another server has started it. */
let turnsWithFilesOf: string | null = null;
const SETTINGS_DIR = path.join(os.homedir(), ".mulmoterminal", "settings");
const hasFiles = (id: string) => existsSync(SETTINGS_DIR) && readdirSync(SETTINGS_DIR).some((name) => name.startsWith(id));
const isRunning = () => (turnsWithFilesOf !== null && hasFiles(turnsWithFilesOf) ? !reattach : reattach);
let probes = 0;
let spawnedArgs: string[] = [];
let spawnedOptions: { unset?: readonly string[]; env?: Record<string, string> } = {};
vi.mock("../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: (_id: string, _file: string, args: string[], _cwd: string, _persistent: boolean, options: typeof spawnedOptions = {}) => {
    spawnedOptions = options;
    spawnedArgs = args;
    if (attachFails) throw new Error("no attach");
    return { term: { pid: 1, onData: vi.fn(), onExit: vi.fn(), write: vi.fn(), kill: vi.fn(), resize: vi.fn() }, tmux: true, reattached: isRunning() };
  },
  ptyWouldReattach: () => {
    probes += 1;
    return isRunning();
  },
}));
vi.mock("../../../../server/agents/claude/claude-help-probe.js", () => ({ refuseUnsupportedPermissionMode: vi.fn() }));
vi.mock("../../../../server/session/spawn/agents/claude-fullscreen-env.js", () => ({ claudeRendererEnv: () => ({}) }));
vi.mock("../../../../server/session/activity/dialog-record.js", () => ({ endDialogsOfOldProcess: () => undefined }));
vi.mock("../../../../server/session/activity/turn-leftovers.js", () => ({ endLeftoversOfOldProcess: () => undefined }));
type Settle = typeof import("../../../../server/session/activity/finished-while-down.js").settleFinishedClaudeTurn;
const settled = vi.fn<Settle>(async () => {});
const claudeSaysItIsIn = vi.fn<(id: string, conversation: string) => Promise<boolean>>(async () => true);
const startedHere = vi.fn<(id: string) => boolean>(() => false);
vi.mock("../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/infra/process/tmux.js")>()),
  tmuxStartedHere: (id: string) => startedHere(id),
}));
vi.mock("../../../../server/session/activity/finished-while-down.js", () => ({ settleFinishedClaudeTurn: (...of: Parameters<Settle>) => settled(...of) }));
vi.mock("../../../../server/agents/claude/claude-peer-registry.js", () => ({
  claudeIsIn: (id: string, conversation: string) => claudeSaysItIsIn(id, conversation),
}));
vi.mock("../../../../server/session/registry.js", () => ({
  knownSessions: new Map(),
  launchChoices: new Map(),
  customAgentSessions: new Map(),
  guiGroupRestriction: () => null,
  rememberGuiGroupRestriction: vi.fn(),
  rememberCustomAgentSession: vi.fn(),
  ptys: new Map(),
  hookedSessions: new Set(),
  resetSessionToolGroups: vi.fn(),
  claimFullGuiMcp: vi.fn(() => true),
}));
vi.mock("../../../../server/session/session-reads.js", () => ({ sessionExistsOnDisk: () => false }));

const recorded = new Map<string, string | null>();
vi.mock("../../../../server/session/credentials/token-sessions.js", () => ({
  rememberTokenSession: (sessionId: string, tokenId: string | null) => recorded.set(sessionId, tokenId),
  sessionToken: (sessionId: string) => recorded.get(sessionId) ?? undefined,
}));

let appendPrompt: string | null = null;
vi.mock("../../../../server/agents/appended-prompt.js", () => ({ appendedSystemPrompt: () => appendPrompt }));
// The real one makes a directory for each session, and writes to the user's own Claude config.
vi.mock("../../../../server/session/session-drops.js", () => ({ ensureDropsDir: () => null }));

let rotationEnabled = true;
vi.mock("../../../../server/config/config-routes.js", () => ({
  getCustomAgents: () => [{ id: "wrap", label: "Wrap", agent: "claude", command: "wrap" }],
  getUserMcpServers: () => [],
  getPrWorkdirFooter: () => false,
  getAppendSystemPrompt: () => false,
  getTerminalSubmit: () => "cr",
  getProviders: () => [],
  getTokenRotation: () => ({ enabled: rotationEnabled, includeDefaultLogin: true, tokens: [] }),
}));

const { claimFullGuiMcp, resetSessionToolGroups } = await import("../../../../server/session/registry.js");
const { createClaudeSpawner } = await import("../../../../server/session/spawn/agents/spawn-claude.js");

const fresh: TokenAssignment = { tokenId: "b", env: { CLAUDE_CODE_OAUTH_TOKEN: "secret-b" }, unset: ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"] };
const kept: TokenAssignment = { tokenId: "a", env: { CLAUDE_CODE_OAUTH_TOKEN: "secret-a" }, unset: ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"] };
const settingsEnv: Record<string, string>[] = [];
const assignToken = vi.fn(() => fresh);
const keptAssignment = vi.fn((tokenId: string | undefined) => (tokenId === "a" ? kept : null));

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
  copilotModel: null,
  cursorBin: "cursor-agent",
  cursorModel: null,
  permissionMode: "acceptEdits",
  guiMcpTools: "mcp__mt",
  gridMcpTools: "mcp__mulmoterminal-render__presentHtml",
  outputBufferLimit: 1000,
  hookSettingsJson: (_host: string, _sessionId: string, env: Record<string, string> = {}) => (settingsEnv.push(env), "{}"),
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
  assignToken,
  keptAssignment,
};

const realPlatform = process.platform;
const onPlatform = (platform: NodeJS.Platform) => Object.defineProperty(process, "platform", { value: platform });

/** What the claim on the GUI tools was told: whether the process is one that runs already. */
const claimedAsReattach = () => vi.mocked(claimFullGuiMcp).mock.lastCall?.[3];

let nextId = 0;
const idOf = (count: number) => `22222222-3333-4444-8555-${String(count).padStart(12, "0")}`;
const freshId = () => idOf(++nextId);
const spawn = (id: string, options: Record<string, unknown> = {}) =>
  createClaudeSpawner(deps).spawnClaudePty(id, null, null, { cwd: process.cwd(), attachGuiMcp: false, ...options });

it("looks for a turn that ended while no server listened only on a session it attached to", async () => {
  settled.mockClear();
  spawn(freshId());
  expect(settled).not.toHaveBeenCalled();
  reattach = true;
  const id = freshId();
  spawn(id);
  const elsewhere = freshId();
  spawn(elsewhere, { startedIn: "/started/here" });
  expect(settled.mock.calls.map((call) => call.slice(0, 3))).toEqual([
    [id, process.cwd(), deps],
    [elsewhere, "/started/here", deps],
  ]);
  // Whose hooks come here is asked of the session itself, and where it is of its own claude.
  const attached = settled.mock.calls[0]?.[3];
  expect(attached?.hooksComeHere()).toBe(false);
  expect(startedHere).toHaveBeenCalledWith(id);
  expect(await attached?.isIn("a-conversation")).toBe(true);
  expect(claudeSaysItIsIn).toHaveBeenCalledWith(id, "a-conversation");
  // "Created" says idle, so it comes before what was found out.
  expect(deps.publishSessionCreated.mock.invocationCallOrder.at(-1)).toBeLessThan(settled.mock.invocationCallOrder.at(-1) ?? 0);
});

beforeEach(() => {
  reattach = false;
  attachFails = false;
  turnsWithFilesOf = null;
  appendPrompt = null;
  rotationEnabled = true;
  probes = 0;
  spawnedOptions = {};
  settingsEnv.length = 0;
  assignToken.mockClear();
  keptAssignment.mockClear();
});

afterEach(() => {
  onPlatform(realPlatform);
  cleanupSessionSettings(idOf(nextId));
});

describe("spawnClaudePty with token rotation (#2919)", () => {
  it("starts a new process on the chosen token, in the settings env, and records it", () => {
    const id = freshId();
    spawn(id);
    expect(settingsEnv.at(-1)).toEqual(fresh.env);
    expect(spawnedOptions.env?.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    expect(spawnedOptions.unset).toEqual(expect.arrayContaining(["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"]));
    expect(recorded.get(id)).toBe("b");
  });

  it("on a reattach, builds on the recorded token and neither re-chooses nor re-records", () => {
    const id = freshId();
    recorded.set(id, "a");
    reattach = true;
    spawn(id);
    expect(assignToken).not.toHaveBeenCalled();
    expect(keptAssignment).toHaveBeenCalledWith("a");
    expect(settingsEnv.at(-1)).toEqual(kept.env);
    expect(recorded.get(id)).toBe("a");
  });

  // The probe can be outdated by the time tmux is asked: what starts then reads what THIS spawn wrote.
  it.each<NodeJS.Platform>(["darwin", "win32"])("on a reattach, writes files of its own and leaves the running agent's (%s)", (platform) => {
    onPlatform(platform);
    const id = freshId();
    const flags = platform === "win32" ? ["--settings", "--mcp-config", "--append-system-prompt-file"] : ["--settings"];
    const start = (server: string) => {
      appendPrompt = server;
      createClaudeSpawner({ ...deps, hookSettingsJson: () => server, mcpConfigJson: () => server }).spawnClaudePty(id, null, null, { cwd: CLAUDE_CWD });
      return flags.map((flag) => spawnedArgs[spawnedArgs.indexOf(flag) + 1] ?? "");
    };
    const texts = (files: string[]) => files.map((file) => readFileSync(file, "utf8"));
    const running = start("server A");
    recorded.set(id, "a");
    reattach = true;
    const attached = start("server B");
    expect(texts(running)).toEqual(flags.map(() => "server A"));
    expect(texts(attached)).toEqual(flags.map(() => "server B"));
    reattach = false;
    expect(start("server C")).toEqual(running);
    expect(texts(running)).toEqual(flags.map(() => "server C"));
  });

  it("leaves the running agent's files where an attach fails, and takes its own", () => {
    const id = freshId();
    const settingsFile = () => spawnedArgs[spawnedArgs.indexOf("--settings") + 1] ?? "";
    spawn(id);
    const running = settingsFile();
    recorded.set(id, "a");
    [reattach, attachFails] = [true, true];
    expect(() => spawn(id)).toThrow("no attach");
    expect(settingsFile()).not.toBe(running);
    expect([running, settingsFile()].map((file) => existsSync(file))).toEqual([true, false]);
  });

  it("records nothing for a process whose files could not be written", () => {
    const id = freshId();
    const occupied = path.join(SETTINGS_DIR, `${id}.json`);
    mkdirSync(path.dirname(occupied), { recursive: true });
    mkdirSync(occupied);
    onTestFinished(() => rmSync(occupied, { recursive: true }));
    writeFileSync(path.join(occupied, "theirs"), "");
    vi.mocked(resetSessionToolGroups).mockClear();
    spawnedArgs = [];
    expect(() => spawn(id)).toThrow(/EISDIR/);
    expect(recorded.has(id)).toBe(false);
    expect(resetSessionToolGroups).not.toHaveBeenCalled();
    expect(spawnedArgs).toEqual([]);
    expect(existsSync(path.join(occupied, "theirs"))).toBe(true);
  });

  it("records a new process where the agent ended while the files were written, which it reads", () => {
    const id = freshId();
    vi.mocked(resetSessionToolGroups).mockClear();
    recorded.set(id, "a");
    reattach = true;
    turnsWithFilesOf = id;
    spawn(id);
    expect(resetSessionToolGroups).toHaveBeenCalledWith(id);
    expect(claimedAsReattach()).toBe(false);
    expect(spawnedArgs[spawnedArgs.indexOf("--settings") + 1]).toMatch(/\.[0-9a-f]{8}\.json$/);
  });

  it("records nothing where another server started the agent while the files were written", () => {
    const id = freshId();
    vi.mocked(resetSessionToolGroups).mockClear();
    turnsWithFilesOf = id;
    spawn(id);
    expect(resetSessionToolGroups).not.toHaveBeenCalled();
    expect(recorded.has(id)).toBe(false);
    expect(claimedAsReattach()).toBe(true);
  });

  it("never rotates a custom agent", () => {
    const id = freshId();
    spawn(id, { customAgentId: "wrap" });
    expect(assignToken).not.toHaveBeenCalled();
    expect(settingsEnv.at(-1)).toEqual({});
    expect(recorded.get(id)).toBeNull();
  });

  it("with rotation off, asks nothing extra and records the process as not rotated", () => {
    rotationEnabled = false;
    const id = freshId();
    spawn(id);
    expect(assignToken).not.toHaveBeenCalled();
    // On Windows the arguments are files, which are named by one more.
    expect(probes).toBe(process.platform === "win32" ? 2 : 1);
    expect(recorded.get(id)).toBeNull();
  });
});
