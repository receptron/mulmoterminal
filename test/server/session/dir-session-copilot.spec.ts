// @vitest-environment node
// A copilot that a restart left running in tmux holds its directory (#4308): copilot keeps one store for every directory, so that is asked.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const listed = vi.hoisted(() => vi.fn<(cwd: string) => Promise<{ id: string; title: string; mtimeMs: number }[]>>());
vi.mock("../../../server/agents/copilot/copilot-sessions.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listCopilotSessionsForCwd: listed,
}));
const { dirSession } = await import("../../../server/session/dir-session.js");

const SURVIVOR = "0b7d2c1e-1111-4222-8333-944455556666";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "mt-dir-"));
  listed.mockReset().mockImplementation(async (cwd) => (cwd === dir ? [{ id: SURVIVOR, title: "", mtimeMs: 1 }] : []));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("names the copilot that still runs there, and none that has ended", async () => {
  expect(await dirSession(dir, null, 42, new Set([SURVIVOR]))).toMatchObject({ id: SURVIVOR, agent: "copilot" });
  expect(await dirSession(dir, null, 42, new Set(["1c8e3d2f-2222-4333-8444-a55566667777"]))).toBeNull();
});

it("passes on that the store could not be read to one who must know", async () => {
  const unreadable = async (): Promise<never> => {
    throw new Error("locked");
  };
  await expect(dirSession(dir, null, 42, new Set([SURVIVOR]), unreadable)).rejects.toThrow("locked");
});

it("does not ask the store while nothing runs that has no terminal here", async () => {
  expect(await dirSession(dir, null, 42, new Set())).toBeNull();
  expect(listed).not.toHaveBeenCalled();
});
