// @vitest-environment node
// The tmux routes are tested with injected spies (tmux-routes.spec.ts); this holds the PRODUCTION
// wiring to what they assume. A `requestCellClose` left out or wired as a no-op would let
// `/api/session/:id/close` reap the session while the cell is told it did not end (#3067).
import { describe, it, expect, vi, afterEach } from "vitest";
import { tmuxRouteDeps } from "../../../server/routes/app-routes.js";
import { markSessionPlaced, ptys } from "../../../server/session/registry.js";
import { announceCellClose } from "../../../server/session/cell-close-announce.js";
import { tmuxHeldSessionIdsAsync } from "../../../server/infra/process/tmux.js";

type Entry = NonNullable<ReturnType<typeof ptys.get>>;
const ID = "01234567-89ab-cdef-0123-456789abcdef";
const CLOSE_ID = "c1c1c1c1-0000-4000-8000-000000000001";
const isEntry = (value: unknown): value is Entry => typeof value === "object" && value !== null;

afterEach(() => {
  ptys.delete(ID);
});

describe("tmuxRouteDeps — the close route's production wiring (#3067)", () => {
  it("marks the live entry so its exit tells the cell the session ended", () => {
    const entry: unknown = { tmux: true, ws: null, cwd: "/repo", agent: "claude" };
    if (!isEntry(entry)) throw new Error("fixture");
    ptys.set(ID, entry);
    tmuxRouteDeps({ isAllowedOrigin: () => true, reap: vi.fn() }).requestCellClose(ID, CLOSE_ID);
    expect(ptys.get(ID)?.closeRequested).toBe(true);
    // The exit frame names the same decision the route's push will (#4073).
    expect(ptys.get(ID)?.closeId).toBe(CLOSE_ID);
  });

  it("does nothing, and does not throw, for a session with no live entry", () => {
    expect(() => tmuxRouteDeps({ isAllowedOrigin: () => true, reap: vi.fn() }).requestCellClose(ID, CLOSE_ID)).not.toThrow();
    expect(ptys.has(ID)).toBe(false);
  });

  it("reaps with the server's reap and marks placed with the registry's", () => {
    const reap = vi.fn();
    const deps = tmuxRouteDeps({ isAllowedOrigin: () => true, reap });
    expect(deps.reapSession).toBe(reap);
    expect(deps.markPlaced).toBe(markSessionPlaced);
    // The listener the server sets on this module is what publishes the cell-close push (#4073).
    expect(deps.announceCellClose).toBe(announceCellClose);
    // Asked without blocking, and never trusting a cached "no tmux" from a boot probe that timed out.
    expect(deps.heldSessionIds).toBe(tmuxHeldSessionIdsAsync);
    expect(deps.newCloseId()).not.toBe(deps.newCloseId());
  });

  // A direct pty ends with the reap; a tmux one, or none, is confirmed by asking tmux.
  it.each([
    { name: "a direct pty", entry: { tmux: false }, direct: true },
    { name: "a tmux client", entry: { tmux: true }, direct: false },
    { name: "an entry that does not say", entry: {}, direct: true },
    { name: "no live entry", entry: null, direct: false },
  ])("calls $name direct: $direct", ({ entry, direct }) => {
    const fixture: unknown = entry && { ws: null, cwd: "/repo", agent: "claude", ...entry };
    if (isEntry(fixture)) ptys.set(ID, fixture);
    expect(tmuxRouteDeps({ isAllowedOrigin: () => true, reap: vi.fn() }).isDirectPty(ID)).toBe(direct);
  });
});
