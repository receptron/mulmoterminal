// @vitest-environment node
//
// agy's MCP registration is written per DIRECTORY (`.agents/mcp_config.json`), so it is shared by
// every antigravity session running there — and a REATTACH must not touch it.
//
// spawnAntigravityPty is reached by both paths: a genuinely new agy, and the one ws-routes comes
// back through after the server restarts while the tmux session (and its agy) kept running. The agy
// in that pane read the file once, at its own start; nothing re-reads it. So a rewrite on a
// reattach cannot affect the process being reattached — it can only speak for the OTHER sessions in
// the directory.
//
// The damaging case is not hypothetical: an unconditional sync with an empty list would CLEAR the
// entries every live agy in that directory is using (#1443; grok's in #1441). A lookup that FAILED
// arrives as null and is never synced; an empty list is a lookup that found nothing.
import { describe, it, expect, vi, beforeEach } from "vitest";

const ID = "sess-antigravity-1";
const CWD = "/home/me/project";

let reattaching = false;
const syncAntigravityMcpConfig = vi.fn();

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: () => ({ term: fakeTerm(), tmux: true, reattached: reattaching }),
  ptyWouldReattach: () => reattaching,
}));

vi.mock("../../../../../server/agents/antigravity/antigravity-mcp.js", () => ({
  syncAntigravityMcpConfig: (cwd: string, groups: readonly string[]) => syncAntigravityMcpConfig(cwd, groups),
}));

vi.mock("../../../../../server/agents/antigravity/antigravity-trust.js", () => ({ antigravityMayAskTrust: () => false }));

// The conversation-id watcher reads the real brain directory and would outlive the test.
vi.mock("../../../../../server/agents/antigravity/antigravity-session.js", () => ({
  antigravityBrainRoot: () => `${CWD}/.antigravity/brain`,
  snapshotAntigravitySessions: () => new Set<string>(),
  watchForAntigravitySession: () => Promise.resolve(null),
}));

vi.mock("../../../../../server/session/activity/dialog-record.js", () => ({ endDialogsOfOldProcess: () => undefined }));
vi.mock("../../../../../server/session/activity/turn-leftovers.js", () => ({ endLeftoversOfOldProcess: () => undefined }));
vi.mock("../../../../../server/session/registry.js", () => ({
  ptys: new Map(),
  claimedAntigravityConversations: new Set<string>(),
  antigravityConfirmedConversations: new Map<string, string>(),
  antigravityUncheckedSurvivors: new Set<string>(),
  antigravityConversations: new Map(),
  isUserScheduledSession: () => false,
  refreshUserScheduledSessionsSync: () => true,
  rememberAntigravityConversation: vi.fn(),
}));

// The relay wires activity/output plumbing this spec is not about, and it would reach the pubsub.
vi.mock("../../../../../server/session/pty/pty-relay.js", () => ({ wireAgentPtyRelay: vi.fn() }));

const fakeTerm = () => ({ pid: 1, onData: vi.fn(), onExit: vi.fn(), write: vi.fn(), kill: vi.fn(), resize: vi.fn() });

const { createAntigravitySpawner } = await import("../../../../../server/session/spawn/agents/spawn-antigravity.js");

const deps = { antigravityBin: "agy", antigravityModel: null } as unknown as Parameters<typeof createAntigravitySpawner>[0];
const spawn = (groups: readonly string[] | null) => createAntigravitySpawner(deps).spawnAntigravityPty(ID, null, null, CWD, { mcpGroups: groups as never });

describe("spawnAntigravityPty and the directory's shared .agents/mcp_config.json", () => {
  beforeEach(() => {
    reattaching = false;
    syncAntigravityMcpConfig.mockClear();
  });

  it("registers the directory's groups when it really starts agy", () => {
    spawn(["render"]);
    expect(syncAntigravityMcpConfig).toHaveBeenCalledWith(CWD, ["render"]);
  });

  it("does not touch the file when tmux will reattach an already-running agy", () => {
    reattaching = true;
    spawn(["render"]);
    expect(syncAntigravityMcpConfig).not.toHaveBeenCalled();
  });

  // An empty list is a lookup that found nothing; it still must not reach the file on a reattach.
  it("does not clear everything when a reattach arrives with no groups resolved", () => {
    reattaching = true;
    spawn([]);
    expect(syncAntigravityMcpConfig).not.toHaveBeenCalled();
  });

  // A lookup that failed: the file is shared, so it is left as it is rather than rewritten from "none".
  it("does not touch the file when the directory's groups could not be read", () => {
    spawn(null);
    expect(syncAntigravityMcpConfig).not.toHaveBeenCalled();
  });
});
