// @vitest-environment node
// Which sessions the user opened (#4308): one that is not known to be theirs never passes for one.
import { beforeEach, expect, it, vi } from "vitest";
import type { SavedFile } from "../../../server/infra/fs/saved-map.js";
import { createUserSessions, KEPT_USER_SESSIONS, type UserSession } from "../../../server/session/user-sessions.js";

let disk: unknown;
let isWorking: boolean;
const file: SavedFile<UserSession> = {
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

it("knows a session of the user's over a restart, and takes no other for one", async () => {
  const before = createUserSessions(file);
  before.note("cell");
  await before.idle();
  const after = createUserSessions(file);
  expect([await after.has("cell"), await after.has("other")]).toEqual([true, false]);
});

it("knows those of its own when the file cannot be read, and does not guess at the others", async () => {
  isWorking = false;
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const sessions = createUserSessions(file);
  sessions.note("cell");
  expect(await sessions.has("cell")).toBe(true);
  await expect(sessions.has("other")).rejects.toThrow("disk gone");
  expect(said).toHaveBeenCalled();
  said.mockRestore();
});

it("keeps the newest, and leaves out what is no session", async () => {
  disk = [null, { session: 3 }, ...Array.from({ length: KEPT_USER_SESSIONS }, (_, index) => ({ session: `s-${index}` }))];
  const sessions = createUserSessions(file);
  sessions.note("newest");
  await sessions.idle();
  expect([await sessions.has("s-1"), await sessions.has("newest")]).toEqual([true, true]);
  expect(await createUserSessions(file).has("s-0")).toBe(false);
});
