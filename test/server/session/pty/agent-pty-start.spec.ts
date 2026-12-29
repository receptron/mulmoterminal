// @vitest-environment node
//
// startAgentPty is the last step of every agent spawner, so what each agent decides — program,
// argv, environment, the start line's note — must reach the pty and the registry unchanged.
// Driven over generated starts rather than one example, because the spawners differ exactly in
// those inputs.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { TERMINAL_AGENTS } from "../../../../common/sessionAgent.js";
import type { PtySpawnEnv } from "../../../../server/session/pty/pty-spawn.js";
import { seededRandom } from "../../../helpers/seededRandom.js";

interface SpawnCall {
  sessionId: string;
  file: string;
  args: string[];
  cwd: string;
  persistent: boolean;
  options: PtySpawnEnv | undefined;
}
const spawnCalls: SpawnCall[] = [];
const order: string[] = [];
const outcome = { tmux: true, reattached: false, pid: 1, throws: false, psmux: false };
let unsure: { mayHaveAttached?: true } = {};

vi.mock("../../../../server/session/pty/pty-spawn.js", () => ({
  ptyWouldReattach: () => outcome.reattached,
  SpawnRefusedError: class extends Error {},
  ptySpawn: (sessionId: string, file: string, args: string[], cwd: string, persistent: boolean, options?: PtySpawnEnv) => {
    order.push("ptySpawn");
    spawnCalls.push({ sessionId, file, args, cwd, persistent, options });
    if (outcome.throws) throw new Error("spawn refused");
    return { term: { pid: outcome.pid, onData }, tmux: outcome.tmux, reattached: outcome.reattached, ...unsure };
  },
}));

// The pty's first output is what an attached session is asked for its mark at.
const firstOutput = { listeners: [] as (() => void)[], disposed: 0 };
const onData = (listener: () => void) => {
  firstOutput.listeners.push(listener);
  return {
    dispose: () => {
      firstOutput.disposed += 1;
    },
  };
};
const settled: string[] = [];
const noted: unknown[][] = [];
const stillAsking: string[] = [];
vi.mock("../../../../server/session/agent-startup.js", () => ({
  noteAgentStarted: (...of: unknown[]) => void noted.push(of),
  noteStillAsking: (sessionId: string) => void stillAsking.push(sessionId),
  settleAttached: async (sessionId: string) => void settled.push(sessionId),
}));

// psmux starts panes with no shell to run the exit recorder in.
vi.mock("../../../../server/infra/process/tmux.js", () => ({ tmuxIsPsmux: () => outcome.psmux, STARTUP_MARK_ENV: "MARK" }));

// Only the tables: the real registry hydrates its logs from the user's home on import.
vi.mock("../../../../server/session/registry.js", () => ({
  ...{ ptys: new Map(), activity: new Map(), permissionAsks: new Map(), hiddenSessions: new Set() },
  claimActivityOwnership: () => undefined,
  persistActivityState: () => undefined,
}));

const { startAgentPty } = await import("../../../../server/session/pty/agent-pty-start.js");
const { startAlone } = await import("../../../../server/session/alone-in-dir.js");
const { heldSessions } = await import("../../../../server/session/agents-at-work.js");
const { activity, permissionAsks, ptys } = await import("../../../../server/session/registry.js");
const { otherWriteCount, noteOtherWrite, watchedDialog, watchOtherWrites } = await import("../../../../server/session/write-to-session.js");

const { noteBox, textLeftInBox } = await import("../../../../server/session/left-in-box.js");

const GENERATED_STARTS = 200;
/** Every Claude session is created with the mark, and no other unless its spawner says that it may ask something first. */
const markFor = (agent: string): Record<string, string> => (agent === "claude" ? { MARK: "1" } : {});
const random = seededRandom(1);
const { pick } = random;

const generateStart = (index: number) => {
  const spawnEnv: PtySpawnEnv = pick<PtySpawnEnv>([
    {},
    { env: { MULMOTERMINAL_SESSION_ID: `s${index}` }, binEnvVar: "GROK_BIN" },
    { binEnvVar: "COPILOT_BIN", env: { COPILOT_HOME: "/home/me/.copilot" } },
    { unset: ["ANTHROPIC_API_KEY"], env: {}, preflight: () => undefined },
  ]);
  return {
    sessionId: `11111111-2222-4333-8444-${String(index).padStart(12, "0")}`,
    ws: null,
    cwd: pick(["/w", "/w/me/project", "/tmp/with space"]),
    agent: pick(TERMINAL_AGENTS),
    file: pick(["claude", "ollama", "/usr/local/bin/cursor-agent"]),
    args: pick([[], ["--resume", "abc"], ["launch", "claude", "--", "--session-id", `s${index}`]]),
    spawnEnv,
    note: pick([null, "resume conv-1", "via nemotron resume x"]),
  };
};

let logged: string[] = [];
let clockMs = 0;
beforeEach(() => {
  spawnCalls.length = 0;
  order.length = 0;
  logged = [];
  ptys.clear();
  firstOutput.listeners.length = 0;
  firstOutput.disposed = 0;
  settled.length = 0;
  noted.length = 0;
  stillAsking.length = 0;
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    order.push("log");
    logged.push(line);
  });
  vi.spyOn(Date, "now").mockImplementation(() => {
    order.push("now");
    return ++clockMs;
  });
});
afterEach(() => vi.restoreAllMocks());

describe("startAgentPty", () => {
  it("starts nothing for one that is to be alone where another has come", async () => {
    const start = { ...generateStart(0), cwd: "/wt/another came" };
    ptys.set("another", { cwd: start.cwd, agent: "claude" } as never);
    await expect(startAlone(start.sessionId, start.cwd, async () => startAgentPty(start))).rejects.toThrow("already works in");
    expect(spawnCalls).toEqual([]);
    expect(ptys.has(start.sessionId)).toBe(false);
  });

  // It can lose this terminal before anything has looked, and a shell left beside it must not count as the agent for ever.
  it.each([
    ["started under the recorder", { reattached: false, psmux: false }, true],
    ["attached to, which may be of a version before the recorder", { reattached: true, psmux: false }, false],
    ["started in psmux, which has none", { reattached: false, psmux: true }, false],
  ])("notes at once that an agent's end can be told by its pane, for one %s", (_what, how, isNoted) => {
    const noteRecorded = vi.spyOn(heldSessions, "noteRecorded").mockImplementation(() => undefined);
    Object.assign(outcome, { tmux: true, throws: false, ...how });
    const start = generateStart(0);
    startAgentPty(start);
    expect(noteRecorded.mock.calls).toEqual(isNoted ? [[start.sessionId]] : []);
  });

  it("hands every spawner's choices to the pty and the registry unchanged", () => {
    const agents = new Set<string>();
    for (let index = 1; index <= GENERATED_STARTS; index += 1) {
      const start = generateStart(index);
      agents.add(start.agent);
      Object.assign(outcome, { tmux: random.fraction() < 0.5, reattached: random.fraction() < 0.5, pid: index, throws: false, psmux: random.fraction() < 0.3 });
      spawnCalls.length = 0;
      order.length = 0;
      logged = [];

      const { entry, spawnedAtMs, reattached } = startAgentPty(start);

      expect(spawnCalls).toEqual([
        {
          sessionId: start.sessionId,
          file: start.file,
          args: start.args,
          cwd: start.cwd,
          persistent: true,
          options: {
            ...start.spawnEnv,
            env: { MULMOTERMINAL_SESSION_ID: start.sessionId, ...start.spawnEnv.env, MULMOTERMINAL_SESSION_AGENT: start.agent, ...markFor(start.agent) },
            recordExit: true,
          },
        },
      ]);
      expect(entry).toEqual({
        term: { pid: index, onData },
        ws: null,
        buffer: "",
        cwd: start.cwd,
        tmux: outcome.tmux,
        reattached: outcome.reattached,
        active: false,
        agent: start.agent,
        recordsExit: outcome.tmux && !outcome.psmux,
      });
      expect(ptys.get(start.sessionId)).toBe(entry);
      expect(spawnedAtMs).toBe(clockMs);
      // codex picks its rollout tail from this, so it must be the pty's own answer, not a guess.
      expect(reattached).toBe(outcome.reattached);
      expect(order).toEqual(["ptySpawn", "now", "log"]);
      expect(logged).toHaveLength(1);
      const line = logged[0] ?? "";
      expect(line).toContain(outcome.reattached ? `attached to a running ${start.agent}` : `started ${start.agent}`);
      expect(line).toContain(`session ${start.sessionId}`);
      if (start.note !== null) expect(line).toContain(start.note);
    }
    // Every agent the picker knows, or one spawner's choices went unchecked.
    expect(agents.size).toBe(TERMINAL_AGENTS.length);
  });

  it.each([
    ["claude", false, false, { MARK: "1" }, true],
    ["antigravity", true, false, { MARK: "1" }, true],
    ["antigravity", false, false, {}, false],
    ["codex", false, false, {}, false],
    ["antigravity", true, true, { MARK: "1" }, true],
  ] as const)("creates a session of %s with the mark when it may show a screen first (%s, psmux %s)", (agent, asksFirst, psmux, mark, awaited) => {
    Object.assign(outcome, { tmux: true, reattached: false, throws: false, psmux });
    const start = { ...generateStart(1), agent, spawnEnv: {}, asksFirst };
    startAgentPty(start);
    expect(spawnCalls[0]?.options?.env).toEqual({ MULMOTERMINAL_SESSION_ID: start.sessionId, MULMOTERMINAL_SESSION_AGENT: agent, ...mark });
    expect(noted).toEqual([[start.sessionId, false, awaited]]);
  });

  it.each([
    ["claude", false, true],
    ["claude", true, true],
    ["antigravity", false, true],
    ["antigravity", true, false],
    ["codex", false, false],
  ] as const)("asks an attached session of %s whether it carries the mark, on psmux %s: %s", (agent, psmux, asked) => {
    Object.assign(outcome, { tmux: true, reattached: true, throws: false, psmux });
    const start = { ...generateStart(1), agent, asksFirst: agent === "antigravity" };
    startAgentPty(start);
    expect(noted).toEqual([[start.sessionId, true, asked]]);
  });

  it.each([
    ["antigravity", true, false, true],
    ["antigravity", false, false, false],
    ["antigravity", true, true, false],
    ["claude", false, false, false],
  ] as const)("takes an attached %s that may ask first (%s, psmux %s) for one that still asks: %s", (agent, asksFirst, psmux, expected) => {
    Object.assign(outcome, { tmux: true, reattached: true, throws: false, psmux });
    const start = { ...generateStart(1), agent, asksFirst };
    startAgentPty(start);
    expect(stillAsking).toEqual(expected ? [start.sessionId] : []);
    Object.assign(outcome, { reattached: false });
    startAgentPty(start);
    expect(stillAsking).toHaveLength(expected ? 1 : 0);
  });

  it("asks an attached session for its mark at the pty's first output, once", () => {
    const start = generateStart(1);
    Object.assign(outcome, { tmux: true, reattached: false, throws: false });
    startAgentPty(start);
    expect(firstOutput.listeners).toHaveLength(0);

    Object.assign(outcome, { reattached: true });
    startAgentPty(start);
    expect(firstOutput.listeners).toHaveLength(1);
    expect(settled).toEqual([]);
    firstOutput.listeners[0]?.();
    expect(settled).toEqual([start.sessionId]);
    expect(firstOutput.disposed).toBe(1);
  });

  it("registers nothing and logs nothing when the pty refuses to start", () => {
    for (let index = 1; index <= GENERATED_STARTS; index += 1) {
      const start = generateStart(index);
      Object.assign(outcome, { throws: true });
      order.length = 0;
      expect(() => startAgentPty(start)).toThrow("spawn refused");
      expect(ptys.has(start.sessionId)).toBe(false);
      expect(order).toEqual(["ptySpawn"]);
    }
  });
});

// "Not attached" is also what a tmux that did not answer in time gives, and the session may be there after all.
it("keeps it of a terminal that it may have attached", () => {
  Object.assign(outcome, { tmux: true, reattached: false, throws: false, psmux: false });
  unsure = { mayHaveAttached: true };
  const start = { sessionId: "unsure", ws: null, cwd: "/w", agent: "codex", file: "codex", args: [], spawnEnv: { env: {} }, note: null } as never;
  expect(startAgentPty(start).entry.mayHaveAttached).toBe(true);
  unsure = {};
  expect(startAgentPty(start).entry).not.toHaveProperty("mayHaveAttached");
});

it.each([[false], [true]])("does not take a start (attached: %s) for the end of text that was left in the box under this id", (reattached) => {
  Object.assign(outcome, { tmux: true, reattached, throws: false, psmux: false });
  const start = generateStart(1);
  noteBox(start.sessionId, true);
  startAgentPty(start);
  expect(textLeftInBox(start.sessionId)).toBe(true);
  noteBox(start.sessionId, false);
});

// A dialog belongs to the process that opened it (#4225): its client can be lost and the process die after.
describe("a dialog open under this id", () => {
  const start = (reattached: boolean): void => {
    Object.assign(outcome, { reattached, throws: false });
    activity.set("left", { working: true, presumedIdle: true, background: 1, unawaited: 2, dialogs: [{ kind: "question", at: 1, toolUseId: "q1" }] });
    permissionAsks.set("left", { toolName: "Bash", toolInput: {} });
    watchOtherWrites("left", "q1");
    noteOtherWrite("left");
    startAgentPty({ sessionId: "left", ws: null, cwd: "/w", agent: "claude", file: "claude", args: [], spawnEnv: {}, note: null });
  };
  afterEach(() => {
    outcome.reattached = false;
  });

  it("stays when the running agent is attached to", () => {
    start(true);
    expect(activity.get("left")?.dialogs).toHaveLength(1);
    expect(activity.get("left")).toMatchObject({ presumedIdle: true, background: 1, unawaited: 2 });
    expect(watchedDialog("left")).toBe("q1");
  });

  it("goes with everything an answer to it would be checked against when a new one is started", () => {
    start(false);
    // Not that it is idle by its record alone: tmux may not have answered in time, and it is the old process after all.
    expect(activity.get("left")).toEqual({
      working: true,
      presumedIdle: true,
      background: 0,
      unawaited: 0,
      resultPending: false,
      event: "LeftoversDropped",
    });
    expect([permissionAsks.has("left"), watchedDialog("left"), otherWriteCount("left")]).toEqual([false, undefined, 0]);
  });
});

// Last: what was started alone is known for good, and the directories above would be compared with it.
describe("startAgentPty beside one that the server started alone", () => {
  it.each([
    ["with no tmux", { tmux: false, psmux: false }],
    ["in tmux", { tmux: true, psmux: false }],
    ["in psmux", { tmux: true, psmux: true }],
  ])("starts no agent there %s, but connects to one, and starts a shell", async (what, how) => {
    Object.assign(outcome, { reattached: false, throws: false, ...how });
    vi.spyOn(heldSessions, "isKnown").mockReturnValue(true);
    const start = { ...generateStart(0), cwd: `/wt/lone ${what}`, agent: "cursor" as const };
    const own = { ...start, sessionId: `own ${what}` };
    await startAlone(own.sessionId, own.cwd, async () => startAgentPty(own));
    expect(() => startAgentPty(start)).toThrow(`session ${own.sessionId} already works in ${start.cwd}`);
    expect(spawnCalls).toHaveLength(1);
    startAgentPty({ ...start, agent: "shell" });
    outcome.reattached = true;
    startAgentPty(start);
    outcome.reattached = false;
    // tmux would start what it is handed if the session went just now, so that is not the agent.
    expect(spawnCalls.slice(1).map(({ file, args }) => [file, args])).toEqual([
      [start.file, start.args],
      [process.execPath, ["-e", ""]],
    ]);
  });
});
