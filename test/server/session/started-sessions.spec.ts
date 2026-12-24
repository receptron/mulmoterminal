// @vitest-environment node
// Which sessions another one started (#4308): one of them must never pass for the user's own terminal.
import { beforeEach, expect, it, vi } from "vitest";
import type { SavedFile } from "../../../server/infra/fs/saved-map.js";
import { createSpawnedSessions } from "../../../server/session/spawned-sessions.js";
import { createStartedSessions, KEPT_STARTED, type StartedSession } from "../../../server/session/started-sessions.js";

let disk: unknown;
let isWorking: boolean;
const file: SavedFile<StartedSession> = {
  read: async () => {
    if (!isWorking) throw new Error("disk gone");
    return structuredClone(disk);
  },
  write: async (records) => {
    disk = structuredClone(records);
  },
};

beforeEach(() => {
  [disk, isWorking] = [null, true];
});

it("knows a session that was started over a restart, and takes no other for one", async () => {
  const before = createStartedSessions(file);
  createSpawnedSessions(before.note).recordSpawn("child", "parent");
  await before.idle();
  const after = createStartedSessions(file);
  expect([await after.has("child"), await after.has("parent")]).toEqual([true, false]);
});

it("knows those of its own when the file cannot be read, and does not guess at the others", async () => {
  isWorking = false;
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const sessions = createStartedSessions(file);
  sessions.note("child");
  expect(await sessions.has("child")).toBe(true);
  await expect(sessions.has("other")).rejects.toThrow("disk gone");
  expect(said).toHaveBeenCalled();
  said.mockRestore();
});

it("keeps the newest, and leaves out what is no session", async () => {
  disk = [null, { session: 3 }, ...Array.from({ length: KEPT_STARTED }, (_, index) => ({ session: `s-${index}` }))];
  const sessions = createStartedSessions(file);
  sessions.note("newest");
  await sessions.idle();
  expect([await sessions.has("s-1"), await sessions.has("newest")]).toEqual([true, true]);
  expect(await createStartedSessions(file).has("s-0")).toBe(false);
});
