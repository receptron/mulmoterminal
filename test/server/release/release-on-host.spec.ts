// @vitest-environment node
// The preparing of releases on this server's own clones and sessions (#4365).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { QueuedIssue } from "../../../common/issueQueue.js";
import type { ReleaseFacts } from "../../../server/release/release-rules.js";

const entry = (repo: string, dir: string) => ({ repo, dirs: [{ path: dir, orderPriority: null }], primary: null });
const declared = new Map<string, object>([
  ["/clones/r", { afterPrs: 1, afterDays: 9 }],
  ["/clones/lab", { afterPrs: 1, afterDays: 9 }],
]);
const DUE: ReleaseFacts = { mayPush: true, tag: null, publishedAtMs: null, mergedAtMs: [1], prep: null };
const factsOf = vi.fn<(repo: string) => Promise<ReleaseFacts>>(async () => DUE);
const showQuietly = vi.fn();
vi.mock("../../../server/git/repo-dirs.js", () => ({
  repoDirsFromPresets: async () => [entry("O/R", "/clones/r"), entry("o/quiet", "/clones/quiet"), entry("gitlab.com/o/lab", "/clones/lab")],
}));
vi.mock("../../../server/config/dir/dir-config.js", () => ({ loadDirConfig: (dir: string) => ({ release: declared.get(dir) ?? null }) }));
vi.mock("../../../server/release/release-facts.js", () => ({ fetchReleaseFacts: factsOf }));
vi.mock("../../../server/session/unplaced-announce.js", () => ({ showQuietly }));
vi.mock("../../../server/session/agents-at-work.js", () => ({
  heldSessions: { look: async () => true, noteRecorded: vi.fn() },
  isAtWorkOnHost: () => true,
}));

const { BIND_HOST, CLAUDE_CWD, MULMOTERMINAL_HOME, PORT } = await import("../../../server/config/env.js");
const { perServerFile } = await import("../../../server/infra/fs/saved-map.js");
const { isKeptForWork } = await import("../../../server/session/kept-for-work.js");
const { isComingBack } = await import("../../../server/session/coming-back.js");
const { promptCounts } = await import("../../../server/session/registry.js");
const { releasesOnHost } = await import("../../../server/release/release-on-host.js");

const FILE = perServerFile(MULMOTERMINAL_HOME, "releases", BIND_HOST, PORT);
const spawnIssueSession = vi.fn<(...args: unknown[]) => Promise<{ sessionId: string }>>(async () => ({ sessionId: "s" }));
const queued = (repo: string, state: QueuedIssue["state"]) => [{ repo, state }] as unknown as QueuedIssue[];
const saved = (repo: string, session: string, overAtMs: number | null) => ({
  ...{ repo, session, overAtMs, startedAtMs: 1, triedAtMs: 1 },
  ...{ tries: 1, isAssigned: true, isReplacing: false },
});
const startWith = (issues: QueuedIssue[]) =>
  releasesOnHost({ spawnIssueSession: spawnIssueSession as never, issues: async () => issues, close: async () => true })();
const firstPass = async () => {
  vi.advanceTimersByTime(60_000);
  vi.useRealTimers();
  await vi.waitFor(() => expect(factsOf).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
};

beforeEach(() => {
  mkdirSync(MULMOTERMINAL_HOME, { recursive: true });
  writeFileSync(FILE, "[]");
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("prepares one in the workspace for a repository on GitHub that declares it, and keeps its session", async () => {
  startWith(queued("o/r", "held"));
  await firstPass();
  expect(factsOf.mock.calls).toEqual([["O/R"]]);
  expect(spawnIssueSession).toHaveBeenCalledTimes(1);
  const [agent, cwd, turn, , , options] = spawnIssueSession.mock.calls[0] ?? [];
  expect([agent, cwd]).toEqual(["claude", CLAUDE_CWD]);
  expect(turn).toContain("/clones/r");
  // The spawner keeps to the time only when both are given.
  expect(options).toMatchObject({ allTools: true, typeSeedUntilMs: expect.any(Number), onSeedSent: expect.any(Function) });
  const session = String(showQuietly.mock.calls[0]?.[0]);
  expect(options).toMatchObject({ sessionId: session });
  expect(isKeptForWork(session)).toBe(true);
  const isAssigned = () => JSON.parse(readFileSync(FILE, "utf8"))[0].isAssigned;
  expect(isAssigned()).toBe(false);
  promptCounts.set(session, 1);
  await vi.waitFor(() => expect(isAssigned()).toBe(true), { timeout: 3000 });
});

it.each(["queued", "starting", "running"] as const)("waits while an issue of the repository is %s", async (state) => {
  startWith(queued("o/r", state));
  await firstPass();
  expect(spawnIssueSession).not.toHaveBeenCalled();
});

it("keeps the sessions of before from its very start, and has their pages wait", async () => {
  writeFileSync(FILE, JSON.stringify([saved("o/r", "before", null), saved("o/other", "over", 5)]));
  releasesOnHost({ spawnIssueSession: spawnIssueSession as never, issues: async () => [], close: async () => true });
  expect(isKeptForWork("before")).toBe(true);
  expect(isKeptForWork("over")).toBe(false);
  expect([await isComingBack("before"), await isComingBack("over")]).toEqual([true, false]);
  expect(isKeptForWork("another")).toBe(false);
});
