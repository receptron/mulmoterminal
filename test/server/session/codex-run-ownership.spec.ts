// @vitest-environment node
//
// A scheduled codex run records its turn end only from a rollout that starts with the prompt it typed
// (#4025): a rollout attributed by timing can be another chat's, and recording that one would say the
// skill ran when it did not.
import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  expectCodexFirstPrompt,
  expectedCodexFirstPrompt,
  forgetCodexFirstPrompt,
  ownsRollout,
  readFirstCodexPrompt,
} from "../../../server/session/activity/codex-run-ownership.js";
import { applyBoundary } from "../../../server/session/activity/codex-activity-track.js";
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

async function hookCallsAfterEnd(file: string | undefined): Promise<{ didError: boolean }[]> {
  const hook = vi.fn();
  registerCompletionHook(SESSION, hook);
  applyBoundary(SESSION, "completed", deps(), file);
  await vi.waitFor(() => new Promise((resolve) => setTimeout(resolve, 20)));
  return hook.mock.calls.map(([outcome]) => outcome);
}

afterEach(() => {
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
    expect(await hookCallsAfterEnd(rollout([meta, preamble, userItem(PROMPT)]))).toEqual([{ didError: false }]);
  });

  it("is not recorded from another chat's rollout, nor without one", async () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    expect(await hookCallsAfterEnd(rollout([meta, preamble, userItem("fix the login bug")]))).toEqual([]);
    expect(await hookCallsAfterEnd(undefined)).toEqual([]);
  });

  it("is reported as before for a session with no expected prompt", async () => {
    expect(await hookCallsAfterEnd(rollout([meta, userItem("anything")]))).toEqual([{ didError: false }]);
  });

  it("forgets the expectation when asked", () => {
    expectCodexFirstPrompt(SESSION, PROMPT);
    forgetCodexFirstPrompt(SESSION);
    expect(expectedCodexFirstPrompt(SESSION)).toBeUndefined();
  });
});
