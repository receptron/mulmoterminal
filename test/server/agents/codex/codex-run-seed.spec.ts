// @vitest-environment node
//
// A scheduled codex run is attributed only the rollout that starts with the seed it typed (#4025): a
// rollout taken by timing can be another chat's, whose transcript, resume and pushes the run would
// then carry, and whose finished turn would record the skill as run.
import { describe, it, expect, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFirstCodexPrompt } from "../../../../server/agents/codex/codex-run-seed.js";
import { scheduledRunSeed, startsWithSeed } from "../../../../server/session/scheduled/scheduled-run-seed.js";
import { pickSeededSession, watchForCodexSession, type FreshScan } from "../../../../server/agents/codex/codex-session.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
const OTHER_SESSION = "99999999-2222-4333-8444-555555555555";
const MESSAGE = 'Use the "news" skill: read "/w/.claude/skills/news/SKILL.md" and follow its instructions.';
const SEED = scheduledRunSeed(MESSAGE, SESSION);
const UUID_A = "019f251d-001c-7542-b13e-9a627effce52";
const UUID_B = "019db01d-aaa3-7ba2-b597-b29a7fca488f";
const dirs: string[] = [];

const line = (record: unknown): string => JSON.stringify(record);
const meta = (id: string, cwd = "/w") => line({ type: "session_meta", payload: { id, cwd } });
const preamble = line({
  type: "response_item",
  payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>cwd</environment_context>" }] },
});
const userItem = (text: string) => line({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } });
const userEvent = (text: string) => line({ type: "event_msg", payload: { type: "user_message", message: text } });

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "mt-codex-seed-"));
  dirs.push(dir);
  return dir;
}

const pad = (n: number): string => String(n).padStart(2, "0");
function writeRollout(root: string, id: string, lines: readonly string[]): string {
  const now = new Date();
  const dir = path.join(root, String(now.getFullYear()), pad(now.getMonth() + 1), pad(now.getDate()));
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `rollout-x-${id}.jsonl`);
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

const newScan = (): FreshScan => ({ startedAt: new Date(), metaCache: new Map(), foreign: new Set() });

afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe("scheduledRunSeed", () => {
  it("is the message with the session's own id after it", () => {
    expect(scheduledRunSeed("the prompt", SESSION)).toBe(`the prompt (scheduled run ${SESSION})`);
  });
});

describe("startsWithSeed", () => {
  it("accepts the seed as typed, whitespace folded", () => {
    expect(startsWithSeed(SEED, SEED)).toBe(true);
    expect(startsWithSeed(SEED, `  ${SEED.replace(" skill:", "  skill:")}\n`)).toBe(true);
  });

  it("refuses another prompt, another window's seed, a prefix, a longer text, or none", () => {
    expect(startsWithSeed(SEED, "fix the login bug")).toBe(false);
    expect(startsWithSeed(SEED, scheduledRunSeed(MESSAGE, OTHER_SESSION))).toBe(false);
    expect(startsWithSeed(SEED, MESSAGE)).toBe(false);
    expect(startsWithSeed(SEED, `${SEED} and more`)).toBe(false);
    expect(startsWithSeed(SEED, null)).toBe(false);
  });
});

describe("readFirstCodexPrompt", () => {
  it("skips codex's own preamble and reads the first prompt, in either record shape", async () => {
    const root = tempDir();
    expect(await readFirstCodexPrompt(writeRollout(root, UUID_A, [meta(UUID_A), preamble, userItem(SEED), userItem("later")]))).toBe(SEED);
    expect(await readFirstCodexPrompt(writeRollout(root, UUID_B, [meta(UUID_B), userEvent(SEED), userEvent("later")]))).toBe(SEED);
  });

  it("answers null for a rollout with no prompt, a torn line, or no file", async () => {
    expect(await readFirstCodexPrompt(writeRollout(tempDir(), UUID_A, [meta(UUID_A), preamble, "{torn"]))).toBeNull();
    expect(await readFirstCodexPrompt(path.join(tmpdir(), "mt-no-such-rollout.jsonl"))).toBeNull();
  });
});

describe("pickSeededSession", () => {
  it("never takes or claims another chat's rollout, however alone it is", async () => {
    const root = tempDir();
    const foreign = writeRollout(root, UUID_A, [meta(UUID_A), userItem("fix the login bug")]);
    const claimed = new Set<string>();
    const scan = newScan();
    expect(await pickSeededSession(root, new Set(), "/w", SEED, claimed, scan)).toBeNull();
    expect(claimed.size).toBe(0);
    expect(scan.foreign.has(foreign)).toBe(true);
  });

  it("refuses another window of the same skill", async () => {
    const root = tempDir();
    writeRollout(root, UUID_A, [meta(UUID_A), userItem(scheduledRunSeed(MESSAGE, OTHER_SESSION))]);
    expect(await pickSeededSession(root, new Set(), "/w", SEED, new Set(), newScan())).toBeNull();
  });

  // Two codex chats started together in one directory: timing cannot tell them apart, the seed can.
  it("takes its own rollout and claims it, beside another new one in the same directory", async () => {
    const root = tempDir();
    writeRollout(root, UUID_A, [meta(UUID_A), userItem("fix the login bug")]);
    const mine = writeRollout(root, UUID_B, [meta(UUID_B), preamble, userItem(SEED)]);
    const claimed = new Set<string>();
    expect(await pickSeededSession(root, new Set(), "/w", SEED, claimed, newScan())).toEqual({ id: UUID_B, cwd: "/w", canBeSessions: true, file: mine });
    expect([...claimed]).toEqual([mine]);
  });

  it("waits while its rollout has no prompt yet, and takes it once the seed is written", async () => {
    const root = tempDir();
    const scan = newScan();
    writeRollout(root, UUID_A, [meta(UUID_A)]);
    expect(await pickSeededSession(root, new Set(), "/w", SEED, new Set(), scan)).toBeNull();
    expect(scan.foreign.size).toBe(0);
    const mine = writeRollout(root, UUID_A, [meta(UUID_A), userItem(SEED)]);
    expect((await pickSeededSession(root, new Set(), "/w", SEED, new Set(), scan))?.file).toBe(mine);
  });

  // Another watcher can claim the file while this pick is still reading its first prompt.
  it("drops its own rollout when another watcher claims it during the read", async () => {
    const root = tempDir();
    const mine = writeRollout(root, UUID_A, [meta(UUID_A), userItem(SEED)]);
    const claimed = new Set<string>();
    const picking = pickSeededSession(root, new Set(), "/w", SEED, claimed, newScan());
    claimed.add(mine);
    expect(await picking).toBeNull();
  });

  it("skips a rollout already claimed, one from before the spawn, and one in another directory", async () => {
    const root = tempDir();
    const claimedFile = writeRollout(root, UUID_A, [meta(UUID_A), userItem(SEED)]);
    expect(await pickSeededSession(root, new Set(), "/w", SEED, new Set([claimedFile]), newScan())).toBeNull();
    expect(await pickSeededSession(root, new Set([claimedFile]), "/w", SEED, new Set(), newScan())).toBeNull();
    expect(await pickSeededSession(root, new Set(), "/elsewhere", SEED, new Set(), newScan())).toBeNull();
  });
});

describe("watchForCodexSession with a seed", () => {
  it("passes over a lone foreign rollout and returns its own", async () => {
    const root = tempDir();
    writeRollout(root, UUID_A, [meta(UUID_A), userItem("fix the login bug")]);
    const claimed = new Set<string>();
    const watching = watchForCodexSession(root, new Set(), { cwd: "/w", claimed, seed: SEED, pollMs: 10, maxWaitMs: 2000 });
    const mine = writeRollout(root, UUID_B, [meta(UUID_B), userItem(SEED)]);
    expect((await watching)?.id).toBe(UUID_B);
    expect([...claimed]).toEqual([mine]);
  });

  it("still takes a lone rollout by timing when no seed is given", async () => {
    const root = tempDir();
    const file = writeRollout(root, UUID_A, [meta(UUID_A), userItem("fix the login bug")]);
    expect((await watchForCodexSession(root, new Set(), { cwd: "/w", claimed: new Set(), pollMs: 10, maxWaitMs: 500 }))?.file).toBe(file);
  });
});
