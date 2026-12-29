// @vitest-environment node
//
// A CUSTOM AGENT is the whole point of the feature in one assertion: the user's command line runs
// as the program, and Claude Code's OWN argv — the session id, the hook settings, the permission
// mode, the allowlist — is appended to it unchanged (#1414).
//
// Without that appending it would just be a launcher chip, and the session would have no id to
// resume, no hooks to report with, and no GUI tools. With it, `ollama launch claude --model … --`
// is a drop-in replacement for the `claude` binary.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import type { CustomAgent } from "../../../../common/customAgents.js";

const ID = "11111111-2222-4333-8444-555555555555";

let spawnedFile = "";
let spawnedArgs: string[] = [];
let spawnedOptions: Record<string, unknown> = {};

vi.mock("../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: (_id: string, file: string, args: string[], _cwd: string, _persistent: boolean, options: Record<string, unknown> = {}) => {
    spawnedFile = file;
    spawnedArgs = args;
    spawnedOptions = options;
    return { term: { pid: 1, onData: vi.fn(), onExit: vi.fn(), write: vi.fn(), kill: vi.fn(), resize: vi.fn() }, tmux: true, reattached: false };
  },
  ptyWouldReattach: () => false,
}));

// Stands in for `claude --help`, so asking the spawn's preflight runs no real binary.
const refuseUnsupportedPermissionMode = vi.fn();
vi.mock("../../../../server/agents/claude/claude-help-probe.js", () => ({ refuseUnsupportedPermissionMode }));

// The real map + writer, minus the disk: what a session was started on is persisted (it must
// outlive the pty, since the transcript does), and these tests are about the resolution, not the
// log format — which custom-agent-log.spec.ts covers.
const customAgentSessions = new Map<string, string>();

// The real fold, minus the disk, for the same reason: gui-group-restriction-log.spec.ts covers the
// format. The claim and its release are watched because a restricted session must never claim.
const guiGroupRestrictions = new Map<string, readonly string[]>();
const claimFullGuiMcp = vi.fn(() => true);
const releaseAllToolsSession = vi.fn();

// What the renderer decision answered, and for which directory (#2808); the decision itself is
// claude-fullscreen.spec.ts.
let rendererEnv: Record<string, string> = {};
const rendererAsked: string[] = [];
vi.mock("../../../../server/session/spawn/agents/claude-fullscreen-env.js", () => ({
  claudeRendererEnv: (_sessionId: string, cwd: string) => {
    rendererAsked.push(cwd);
    return rendererEnv;
  },
}));

vi.mock("../../../../server/session/activity/dialog-record.js", () => ({ endDialogsOfOldProcess: () => undefined }));
vi.mock("../../../../server/session/activity/turn-leftovers.js", () => ({ endLeftoversOfOldProcess: () => undefined }));
vi.mock("../../../../server/session/registry.js", () => ({
  knownSessions: new Map(),
  launchChoices: new Map(),
  customAgentSessions,
  rememberCustomAgentSession: (sessionId: string, agentId: string) => customAgentSessions.set(sessionId, agentId),
  guiGroupRestriction: (sessionId: string) => guiGroupRestrictions.get(sessionId) ?? null,
  rememberGuiGroupRestriction: (sessionId: string, groups: readonly string[]) => guiGroupRestrictions.set(sessionId, groups),
  releaseAllToolsSession,
  ptys: new Map(),
  hookedSessions: new Set(),
  resetSessionToolGroups: vi.fn(),
  claimFullGuiMcp,
}));

// The per-session permission mode, in memory: the real one appends to ~/.mulmoterminal.
const permissionModes = vi.hoisted(() => new Map<string, string>());
vi.mock("../../../../server/session/spawn/agents/session-permission-mode.js", () => ({
  sessionPermissionMode: (sessionId: string, asked: string | undefined) => {
    if (asked !== undefined) permissionModes.set(sessionId, asked);
    return permissionModes.get(sessionId) ?? null;
  },
}));

// Whether the session being asked for has a transcript — which is what makes a spawn a RESUME
// rather than a fresh start, and the two follow opposite rules about the picker.
let onDisk = false;
vi.mock("../../../../server/session/session-reads.js", () => ({ sessionExistsOnDisk: () => onDisk }));

const nemotron: CustomAgent = { id: "nemotron", label: "Nemotron", agent: "claude", command: "ollama launch claude --model nemotron-3-ultra:cloud --" };
let configured: CustomAgent[] = [nemotron];

vi.mock("../../../../server/config/config-routes.js", () => ({
  getCustomAgents: () => configured,
  getUserMcpServers: () => [],
  getPrWorkdirFooter: () => false,
  getAppendSystemPrompt: () => false,
  getTerminalSubmit: () => "cr",
  getProviders: () => [],
  getTokenRotation: () => ({ enabled: false, includeDefaultLogin: true, tokens: [] }),
}));

const { createClaudeSpawner } = await import("../../../../server/session/spawn/agents/spawn-claude.js");
const { PORT } = await import("../../../../server/config/env.js");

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

// A per-test session id where the test is not ABOUT the memory: the spawn remembers which
// wrapper an id was started on, so reusing one id across "wrapper" and "plain" would have the
// memory answer the second call and the assertion would be about the wrong thing.
let nextId = 0;
const freshId = () => `11111111-2222-4333-8444-${String(++nextId).padStart(12, "0")}`;
const spawn = (options: Record<string, unknown>, id: string = ID) =>
  createClaudeSpawner(deps).spawnClaudePty(id, null, null, { cwd: process.cwd(), attachGuiMcp: false, ...options });

// The same session id, continued: a transcript exists, so the spawn is a `--resume`.
const resume = (options: Record<string, unknown>, id: string) => {
  onDisk = true;
  try {
    return createClaudeSpawner(deps).spawnClaudePty(id, id, null, { cwd: process.cwd(), attachGuiMcp: false, ...options });
  } finally {
    onDisk = false;
  }
};

beforeEach(() => {
  rendererEnv = {};
  rendererAsked.length = 0;
  configured = [nemotron];
  onDisk = false;
  spawnedFile = "";
  spawnedArgs = [];
  spawnedOptions = {};
});

describe("spawnClaudePty with a custom agent (#1414)", () => {
  it("runs the user's program with their arguments in front of Claude Code's", () => {
    spawn({ customAgentId: "nemotron" }, freshId());
    expect(spawnedFile).toBe("ollama");
    expect(spawnedArgs.slice(0, 6)).toEqual(["launch", "claude", "--model", "nemotron-3-ultra:cloud", "--", "--session-id"]);
  });

  // The argv AFTER the `--` has to be exactly what plain claude would have received — that is
  // what makes the wrapper a replacement for the binary rather than a different way to start it.
  it("appends the identical argv plain claude would have been given", () => {
    // The two spawns need different session ids (see freshId), so the id is masked wherever it
    // appears — `--session-id` and the per-session drops directory under `--add-dir` — and
    // everything else has to match exactly.
    const withoutId = (args: string[], id: string): string[] => args.map((arg) => arg.split(id).join("<id>"));
    const wrapperId = freshId();
    const plainId = freshId();
    spawn({ customAgentId: "nemotron" }, wrapperId);
    const wrapped = spawnedArgs;
    spawn({}, plainId);
    expect(spawnedFile).toBe("claude");
    expect(withoutId(wrapped.slice(wrapped.indexOf("--") + 1), wrapperId)).toEqual(withoutId(spawnedArgs, plainId));
  });

  // `binEnvVar` opts a spawn into the pre-flight "can this run" check, whose message names the env
  // var that would FIX it. A custom agent has no such override — the fix is the config entry — so
  // the check is left off and the child reports its own failure.
  it("keeps the CLAUDE_BIN pre-flight check for plain claude, and drops it for a wrapper", () => {
    spawn({}, freshId());
    expect(spawnedOptions.binEnvVar).toBe("CLAUDE_BIN");
    spawn({ customAgentId: "nemotron" }, freshId());
    expect(spawnedOptions.binEnvVar).toBeUndefined();
  });

  // #2808: the renderer opt-out rides the spawn env beside our own variables, for plain claude and a
  // wrapper alike — a wrapper ends up running Claude Code too.
  it("adds the renderer opt-out to the spawn env, asked for the cell's directory", () => {
    rendererEnv = { CLAUDE_CODE_NO_FLICKER: "0" };
    const plainId = freshId();
    spawn({}, plainId);
    expect(spawnedOptions.env).toMatchObject({ CLAUDE_CODE_NO_FLICKER: "0", MULMOTERMINAL_SESSION_ID: plainId });
    spawn({ customAgentId: "nemotron" }, freshId());
    expect(spawnedOptions.env).toMatchObject({ CLAUDE_CODE_NO_FLICKER: "0" });
    expect(rendererAsked).toEqual([process.cwd(), process.cwd()]);
    rendererEnv = {};
    spawn({}, freshId());
    expect(spawnedOptions.env).not.toHaveProperty("CLAUDE_CODE_NO_FLICKER");
  });

  // #2352: only plain claude is asked whether it takes our --permission-mode. A wrapper's command
  // is the user's, and which claude it ends up running is not ours to find.
  it("asks plain claude whether it takes the permission mode, and not a wrapper", () => {
    refuseUnsupportedPermissionMode.mockClear();
    spawn({}, freshId());
    const preflight = spawnedOptions.preflight;
    expect(typeof preflight).toBe("function");
    const childEnv = { PATH: "/child/bin" };
    if (typeof preflight === "function") preflight(childEnv);
    expect(refuseUnsupportedPermissionMode).toHaveBeenCalledWith("claude", "acceptEdits", childEnv);
    spawn({ customAgentId: "nemotron" }, freshId());
    expect(spawnedOptions.preflight).toBeUndefined();
  });

  // The configured list is the allowlist, and it is read at spawn: an id the browser sends that
  // names nothing starts plain claude rather than nothing at all.
  it("falls back to plain claude for an id the config does not have", () => {
    configured = [];
    spawn({ customAgentId: "nemotron" }, freshId());
    expect(spawnedFile).toBe("claude");
  });

  // A cell restored after a page reload no longer sends the id, and a session resumed as plain
  // claude when it began under a wrapper would move to a different model mid-conversation.
  it("remembers the wrapper when resuming, even with no id in the request", () => {
    const id = freshId();
    spawn({ customAgentId: "nemotron" }, id);
    resume({}, id);
    expect(spawnedFile).toBe("ollama");
  });

  // The other half of the same rule, and the one that bites: the browser re-sends whatever its
  // cell still holds on every reconnect, and clicking a plain Claude row under "or resume here"
  // does NOT change the picker. Honouring the request there would continue someone's
  // conversation on a different model, mid-thread. Same rule as effectiveChoice (#584).
  it("ignores the picker when resuming a session that began without a wrapper", () => {
    const id = freshId();
    spawn({}, id);
    resume({ customAgentId: "nemotron" }, id);
    expect(spawnedFile).toBe("claude");
  });

  // A session whose entry the user has since deleted resolves to nothing and starts on plain
  // claude. The mapping itself is left alone — the log only grows — so re-adding the entry puts
  // the session back on the agent it was started on.
  it("falls back to plain claude when the entry it was started on is gone", () => {
    const id = freshId();
    spawn({ customAgentId: "nemotron" }, id);
    configured = [];
    resume({}, id);
    expect(spawnedFile).toBe("claude");
  });
});

// Same spawner, a different question (#2215): a project cell on a second login is handed its
// directory's GUI tool groups, because its own `.claude.json` has none of the launcher's switches.
describe("spawnClaudePty and a second login's directory groups", () => {
  // What --mcp-config carries. Inline JSON on POSIX; on Windows the argument is a FILE path
  // (session-settings.ts mcpConfigArgument), since cmd.exe cannot carry the JSON intact.
  const mcpConfigArg = (): string | undefined => {
    const at = spawnedArgs.indexOf("--mcp-config");
    const value = at < 0 ? undefined : spawnedArgs[at + 1];
    return value === undefined || value.startsWith("{") ? value : readFileSync(value, "utf8");
  };

  it("hands a project cell its groups as --mcp-config, under the per-group ids", () => {
    const id = freshId();
    spawn({ directoryMcpGroups: ["render"] }, id);
    const parsed: unknown = JSON.parse(mcpConfigArg() ?? "null");
    expect(parsed).toEqual({ mcpServers: { "mulmoterminal-render": { type: "http", url: `http://127.0.0.1:${PORT}/api/mcp/render/${id}` } } });
  });

  it("passes no --mcp-config when there are no groups, exactly as before", () => {
    spawn({ directoryMcpGroups: [] }, freshId());
    expect(mcpConfigArg()).toBeUndefined();
  });

  it("leaves a full-GUI session's config alone — it already carries every tool", () => {
    spawn({ attachGuiMcp: true, directoryMcpGroups: ["render"] }, freshId());
    expect(mcpConfigArg()).toBe("{}");
  });
});

describe("spawnClaudePty limited to some GUI tool groups (#3033)", () => {
  const argAfter = (flag: string): string | undefined => {
    const at = spawnedArgs.indexOf(flag);
    return at < 0 ? undefined : spawnedArgs[at + 1];
  };
  const mcpConfigArg = (): string | undefined => {
    const value = argAfter("--mcp-config");
    return value === undefined || value.startsWith("{") ? value : readFileSync(value, "utf8");
  };
  const handedServers = (): string[] => {
    const parsed: unknown = JSON.parse(mcpConfigArg() ?? "{}");
    const servers = typeof parsed === "object" && parsed !== null && "mcpServers" in parsed ? parsed.mcpServers : {};
    return Object.keys(typeof servers === "object" && servers !== null ? servers : {});
  };

  beforeEach(() => {
    claimFullGuiMcp.mockClear();
    releaseAllToolsSession.mockClear();
  });

  it("hands exactly its groups, even where it would otherwise carry every tool", () => {
    spawn({ attachGuiMcp: true, guiGroups: ["render", "media"] }, freshId());
    expect(handedServers()).toEqual(["mulmoterminal-render", "mulmoterminal-media"]);
  });

  it("releases any all-tools claim and never makes one", () => {
    const id = freshId();
    spawn({ attachGuiMcp: true, guiGroups: ["render"] }, id);
    expect(claimFullGuiMcp).not.toHaveBeenCalled();
    expect(releaseAllToolsSession).toHaveBeenCalledWith(id);
  });

  it("hands no GUI MCP at all for an empty list", () => {
    spawn({ attachGuiMcp: true, guiGroups: [] }, freshId());
    expect(mcpConfigArg()).toBeUndefined();
  });

  it("pre-approves only its own groups' tools", () => {
    spawn({ guiGroups: ["render"] }, freshId());
    expect(argAfter("--allowedTools")).toBe("mcp__mulmoterminal-render__presentHtml");
    spawn({ guiGroups: ["data"] }, freshId());
    expect(spawnedArgs).not.toContain("--allowedTools");
  });

  it("stays limited when the id is spawned again without the field — a resume", () => {
    const id = freshId();
    spawn({ guiGroups: ["data"] }, id);
    resume({ attachGuiMcp: true, directoryMcpGroups: ["render"] }, id);
    expect(handedServers()).toEqual(["mulmoterminal-data"]);
    expect(claimFullGuiMcp).not.toHaveBeenCalled();
  });

  it("leaves an unrestricted session exactly as before", () => {
    spawn({ attachGuiMcp: true }, freshId());
    expect(claimFullGuiMcp).toHaveBeenCalledTimes(1);
    expect(releaseAllToolsSession).not.toHaveBeenCalled();
    expect(argAfter("--allowedTools")).toBe("mcp__mt");
  });

  // The skill-evaluation drafting cell's save folder (#3507): added to the list, alone when the list is
  // otherwise empty, and for that spawn only.
  it("adds a spawn's extra pre-approvals after its own, and carries none into a resume", () => {
    const id = freshId();
    spawn({ attachGuiMcp: true, extraAllowedTools: ["Write(//evals/weekly/**)", "Edit(//evals/weekly/**)"] }, id);
    expect(argAfter("--allowedTools")).toBe("mcp__mt,Write(//evals/weekly/**),Edit(//evals/weekly/**)");
    spawn({ guiGroups: ["data"], extraAllowedTools: ["Write(//evals/weekly/**)"] }, freshId());
    expect(argAfter("--allowedTools")).toBe("Write(//evals/weekly/**)");
    resume({ attachGuiMcp: true }, id);
    expect(argAfter("--allowedTools")).toBe("mcp__mt");
  });
});

// A spawn can start in its own --permission-mode (#3334: a Library promotion starts in plan mode,
// so what it read cannot write before the person approves). Absent, the server's mode, as before.
describe("spawnClaudePty with a permission mode of its own", () => {
  const argAfter = (flag: string): string | undefined => {
    const at = spawnedArgs.indexOf(flag);
    return at < 0 ? undefined : spawnedArgs[at + 1];
  };

  it("passes it to claude and to the pre-flight check, instead of the server's", () => {
    refuseUnsupportedPermissionMode.mockClear();
    spawn({ permissionMode: "plan" }, freshId());
    expect(argAfter("--permission-mode")).toBe("plan");
    const preflight = spawnedOptions.preflight;
    if (typeof preflight === "function") preflight({});
    expect(refuseUnsupportedPermissionMode).toHaveBeenCalledWith("claude", "plan", {});
  });

  it("uses the server's mode when the spawn names none", () => {
    spawn({}, freshId());
    expect(argAfter("--permission-mode")).toBe("acceptEdits");
  });

  // A resume arrives as a plain reconnect, naming no mode; the promotion still holds what it read.
  it("keeps the mode for a later spawn of the same id, a resume included", () => {
    const id = freshId();
    spawn({ permissionMode: "plan" }, id);
    resume({}, id);
    expect(argAfter("--permission-mode")).toBe("plan");
    expect(spawnedArgs).toContain("--resume");
  });
});
