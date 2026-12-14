// @vitest-environment node
//
// A scheduled codex run records its turn end only from a rollout that starts with the prompt it typed
// (#4025): a rollout attributed by timing can be another chat's, and recording that one would say the
// skill ran when it did not.
import { describe, it, expect, vi, afterEach } from "vitest";

// The phone push is watched: a scheduled session must not send another chat's reply as its own.
vi.mock("../../../server/session/activity/task-push.js", () => ({ notifyTaskFinished: vi.fn(async () => {}) }));
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  claimTurnEnd,
  codexRunSeed,
  expectCodexFirstPrompt,
  expectedCodexFirstPrompt,
  forgetCodexFirstPrompt,
  ownsRollout,
  readFirstCodexPrompt,
} from "../../../server/session/activity/codex-run-ownership.js";
import { applyBoundary, settleTurnEnd, trackCodexActivity } from "../../../server/session/activity/codex-activity-track.js";
import { notifyTaskFinished } from "../../../server/session/activity/task-push.js";
import { registerCompletionHook, unregisterCompletionHook } from "../../../server/session/activity/completion-hooks.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
const PROMPT = 'Use the "news" skill: read "/w/.claude/skills/news/SKILL.md" and follow its instructions.';
const dirs: string[] = [];

const line = (record: unknown): string => JSON.stringify(record);
const preamble = line({
  type: "response_item",
  payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>cwd</environment_context>" }] },
});
const userItem = (text: string) => line({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } });
const userEvent = (text: string) => line({ type: "event_msg", payload: { type: "user_message", message: text } });
const meta = line({ type: "session_meta", payload: { id: "r1", cwd: "/w" } });
const event = (type: string) => line({ type: "event_msg", payload: { type } });

function rollout(lines: readonly string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), "mt-codex-own-"));
  dirs.push(dir);
  const file = path.join(dir, "rollout.jsonl");
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

const deps = () => ({
  setWorking: vi.fn(),
  setWaiting: vi.fn(),
  raiseDialog: vi.fn(),
  setBackground: vi.fn(),
  isActive: () => false,
  publishPromptSubmitted: vi.fn(),
  uiPort: "34567",
  isAlive: () => true,
});

/** What one finished turn end reported, once it has been decided: the hook's outcomes and whether
 *  the phone was told. */
async function afterEnd(file: string | undefined): Promise<{ hook: { didError: boolean }[]; pushed: boolean }> {
  const hook = vi.fn();
  registerCompletionHook(SESSION, hook);
  await settleTurnEnd(SESSION, false, "finished", "34567", file);
  return { hook: hook.mock.calls.map(([outcome]) => outcome), pushed: vi.mocked(notifyTaskFinished).mock.calls.length > 0 };
}

const RECORDED = { hook: [{ didError: false }], pushed: true };
const IGNORED = { hook: [], pushed: false };

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(notifyTaskFinished).mockClear();
  forgetCodexFirstPrompt(SESSION);
  unregisterCompletionHook(SESSION);
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe("ownsRollout", () => {
  it("accepts the prompt as typed, whitespace folded", () => {
    expect(ownsRollout(PROMPT, PROMPT)).toBe(true);
    expect(ownsRollout(PROMPT, `  ${PROMPT.replace(" skill:", "  skill:")}\n`)).toBe(true);
  });

  it("refuses another prompt, a prefix of it, or none", () => {
    expect(ownsRollout(PROMPT, "fix the login bug")).toBe(false);
    expect(ownsRollout(PROMPT, PROMPT.slice(0, 20))).toBe(false);
    expect(ownsRollout(PROMPT, `${PROMPT} and more`)).toBe(false);
    expect(ownsRollout(PROMPT, null)).toBe(false);
  });
});

describe("claimTurnEnd", () => {
  it("reads the rollout once, at the first end, and hands every later end the same answer", async () => {
    expect(claimTurnEnd(SESSION, undefined)).toEqual({ kind: "unexpected" });
    expectCodexFirstPrompt(SESSION, PROMPT);
    const first = claimTurnEnd(SESSION, rollout([meta, userItem("fix the login bug")]));
    const later = claimTurnEnd(SESSION, rollout([meta, userItem(PROMPT)]));
    expect([first.kind, later.kind]).toEqual(["first", "later"]);
    expect(first.kind !== "unexpected" && later.kind !== "unexpected" && first.owned === later.owned).toBe(true);
    expect(first.kind !== "unexpected" && (await first.owned)).toBe(false);
  });
});

describe("readFirstCodexPrompt", () => {
  it("skips codex's own preamble and reads the first prompt, in either record shape", async () => {
    expect(await readFirstCodexPrompt(rollout([meta, preamble, userItem(PROMPT), userItem("later")]))).toBe(PROMPT);
    expect(await readFirstCodexPrompt(rollout([meta, userEvent(PROMPT), userEvent("later")]))).toBe(PROMPT);
  });

  it("answers null for a rollout with no prompt, a torn line, or no file", async () => {
    expect(await readFirstCodexPrompt(rollout([meta, preamble, "{torn"]))).toBeNull();
    expect(await readFirstCodexPrompt(path.join(tmpdir(), "mt-no-such-rollout.jsonl"))).toBeNull();
  });
});

describe("a scheduled codex session's turn end", () => {
  it("is recorded from a rollout that starts with its prompt", async () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    expect(await afterEnd(rollout([meta, preamble, userItem(PROMPT)]))).toEqual(RECORDED);
  });

  it("is not recorded from another chat's rollout, nor without one", async () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    expect(await afterEnd(rollout([meta, preamble, userItem("fix the login bug")]))).toEqual(IGNORED);
    expectCodexFirstPrompt(SESSION, PROMPT);
    expect(await afterEnd(undefined)).toEqual(IGNORED);
  });

  // Two windows of one skill type the same message; the session id in the seed tells them apart.
  it("is not recorded from the rollout of another window of the same skill", async () => {
    const other = "99999999-2222-4333-8444-555555555555";
    expectCodexFirstPrompt(SESSION, codexRunSeed(PROMPT, SESSION));
    expect(await afterEnd(rollout([meta, userItem(codexRunSeed(PROMPT, other))]))).toEqual(IGNORED);
    expectCodexFirstPrompt(SESSION, codexRunSeed(PROMPT, SESSION));
    expect(await afterEnd(rollout([meta, userItem(codexRunSeed(PROMPT, SESSION))]))).toEqual(RECORDED);
  });

  // The watcher hands every boundary of one read to applyBoundary at once; a later turn's end must
  // not overtake the first one's while that one's rollout is being read.
  it("is decided by its first end alone when several arrive together", async () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    const file = rollout([meta, userItem(PROMPT)]);
    const hook = vi.fn();
    registerCompletionHook(SESSION, hook);
    const ignored = vi.spyOn(console, "warn");
    (["started", "aborted", "started", "completed"] as const).forEach((boundary) => applyBoundary(SESSION, boundary, deps(), file));
    await vi.waitFor(() => expect(hook).toHaveBeenCalled());
    expect(hook.mock.calls.map(([outcome]) => outcome)).toEqual([{ didError: true }]);
    expect(ignored).not.toHaveBeenCalled();
  });

  // Through the production boundary, so a boundary that skipped the check would be caught here.
  it("neither records nor pushes from a boundary on another chat's rollout", async () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    const hook = vi.fn();
    registerCompletionHook(SESSION, hook);
    const ignored = vi.spyOn(console, "warn").mockImplementation(() => {});
    applyBoundary(SESSION, "completed", deps(), rollout([meta, userItem("fix the login bug")]));
    await vi.waitFor(() => expect(ignored).toHaveBeenCalled());
    expect(hook).not.toHaveBeenCalled();
    expect(notifyTaskFinished).not.toHaveBeenCalled();
  });

  it("is not recorded from a later end when the first one's rollout was not its own", async () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    const hook = vi.fn();
    registerCompletionHook(SESSION, hook);
    await settleTurnEnd(SESSION, false, "finished", "34567", rollout([meta, userItem("fix the login bug")]));
    await settleTurnEnd(SESSION, false, "finished", "34567", rollout([meta, userItem(PROMPT)]));
    expect(hook).not.toHaveBeenCalled();
    expect(notifyTaskFinished).not.toHaveBeenCalled();
  });

  // The production tail, from the rollout on disk to the hook.
  it("is recorded through the rollout tail", async () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    const file = rollout([meta, userItem(PROMPT), event("task_started"), event("task_complete")]);
    const hook = vi.fn();
    registerCompletionHook(SESSION, hook);
    trackCodexActivity(SESSION, file, { startAtEnd: false }, { ...deps(), isAlive: () => hook.mock.calls.length === 0 });
    await vi.waitFor(() => expect(hook).toHaveBeenCalled(), { timeout: 5000 });
    expect(hook.mock.calls.map(([outcome]) => outcome)).toEqual([{ didError: false }]);
  });

  it("is reported as before for a session with no expected prompt", async () => {
    expect(await afterEnd(rollout([meta, userItem("anything")]))).toEqual(RECORDED);
  });

  it("forgets the expectation when asked", () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    forgetCodexFirstPrompt(SESSION);
    expect(expectedCodexFirstPrompt(SESSION)).toBeUndefined();
  });
});
