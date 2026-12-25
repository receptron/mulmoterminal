// @vitest-environment node
// The tmux routes are tested with injected spies (tmux-routes.spec.ts); this holds the PRODUCTION
// wiring to what they assume. A `requestCellClose` left out or wired as a no-op would let
// `/api/session/:id/close` reap the session while the cell is told it did not end (#3067).
import { describe, it, expect, vi, afterEach } from "vitest";
import { tmuxRouteDeps } from "../../../server/routes/app-routes.js";
import { markSessionPlaced, ptys } from "../../../server/session/registry.js";
import { forgetQuestionOf } from "../../../server/session/asked/asked-on-host.js";
import { rememberSessionClosed } from "../../../server/session/closed-sessions.js";
import { announceCellClose } from "../../../server/session/cell-close-announce.js";
import { tmuxHeldSessionIdsAsync } from "../../../server/infra/process/tmux.js";

type Entry = NonNullable<ReturnType<typeof ptys.get>>;
const ID = "01234567-89ab-cdef-0123-456789abcdef";
const isEntry = (value: unknown): value is Entry => typeof value === "object" && value !== null;

afterEach(() => {
  ptys.delete(ID);
});

describe("tmuxRouteDeps — the close route's production wiring (#3067)", () => {
  it("marks the live entry so its exit tells the cell the session ended", () => {
    const entry: unknown = { tmux: true, ws: null, cwd: "/repo", agent: "claude" };
    if (!isEntry(entry)) throw new Error("fixture");
    ptys.set(ID, entry);
    const withdraw = tmuxRouteDeps({ isAllowedOrigin: () => true, reap: vi.fn() }).requestCellClose(ID);
    expect(ptys.get(ID)?.closeRequested).toBe(true);
    // The reap takes the entry out, and its exit reads the mark after that.
    ptys.delete(ID);
    withdraw();
    expect(entry.closeRequested).toBe(false);
  });

  it("does nothing, and does not throw, for a session with no live entry", () => {
    expect(() => tmuxRouteDeps({ isAllowedOrigin: () => true, reap: vi.fn() }).requestCellClose(ID)).not.toThrow();
    expect(ptys.has(ID)).toBe(false);
  });

  it("reaps with the server's reap and marks placed with the registry's", () => {
    const reap = vi.fn();
    const deps = tmuxRouteDeps({ isAllowedOrigin: () => true, reap });
    expect(deps.reapSession).toBe(reap);
    expect(deps.markPlaced).toBe(markSessionPlaced);
    expect(deps.rememberClosed).toBe(rememberSessionClosed);
    expect(deps.forgetQuestion).toBe(forgetQuestionOf);
    // The listener the server sets on this module is what publishes the cell-close push (#4073).
    expect(deps.announceCellClose).toBe(announceCellClose);
    // Asked without blocking; only its answer confirms an end.
    expect(deps.heldSessionIds).toBe(tmuxHeldSessionIdsAsync);
  });
});
