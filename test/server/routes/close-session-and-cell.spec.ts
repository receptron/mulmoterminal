// @vitest-environment node
// The close the phone and the review loop ask for, on the server's own wiring (#4360): ended as a `stop`, the session
// would go just the same, and its cell would stay.
import { afterAll, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../support/scratchHome.js";

vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxHasSession: () => false,
  tmuxHeldSessionIdsAsync: async () => [],
}));

const scratch = takeScratchHome("mt-close-");
const { closeSessionAndCell } = await import("../../../server/routes/app-routes.js");
const { ptys } = await import("../../../server/session/registry.js");
const { isSessionClosed } = await import("../../../server/session/closed-sessions.js");
const { onCellCloseDecided } = await import("../../../server/session/cell-close-announce.js");
const { drainPersistQueues } = await import("../../../server/session/reaping/persist-drain.js");
afterAll(async () => {
  onCellCloseDecided(null);
  await drainPersistQueues();
  scratch.release();
});

const ID = "01234567-89ab-cdef-0123-456789abcdef";
const OTHER = "11234567-89ab-cdef-0123-456789abcdef";

it("closes the cell of the session it names, and of no other", async () => {
  const announced: string[] = [];
  onCellCloseDecided(({ sessionId }) => announced.push(sessionId));
  [ID, OTHER].forEach((id) => ptys.set(id, { tmux: true, ws: null, cwd: "/repo", agent: "claude" } as never));
  // The pty's exit reads the mark, so it has to be there by the time the reap kills it.
  const markedAtReap: unknown[] = [];
  const reap = (id: string): boolean => {
    markedAtReap.push([id, ptys.get(id)?.closeRequested]);
    return ptys.delete(id);
  };
  expect(closeSessionAndCell({ isAllowedOrigin: () => true, reap }, ID)).toBe(true);
  expect(markedAtReap).toEqual([[ID, true]]);
  expect([isSessionClosed(ID), isSessionClosed(OTHER)]).toEqual([true, false]);
  expect(ptys.get(OTHER)?.closeRequested).toBeUndefined();
  await vi.waitFor(() => expect(announced).toEqual([ID]));
});
