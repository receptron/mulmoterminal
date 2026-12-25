// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { CLOSE_TOO_LATE_ERROR, CLOSE_UNCONFIRMED_ERROR, closeTerminalSession } from "../../../../server/backends/remoteHost/closeTerminalSession.js";

const ID = "01234567-89ab-cdef-0123-456789abcdef";
const EXPIRES_AT = 60_000;
const REQUEST = { sessionId: ID, expiresAt: EXPIRES_AT };

/** `gone` holds the answers in the order they are asked for. */
const hostWith = (gone: boolean[], isEnded = true) => {
  const answers = [...gone];
  return { endAndCloseCell: vi.fn(() => isEnded), isGone: vi.fn(async () => answers.shift() ?? false), now: () => EXPIRES_AT - 1 };
};

describe("closeTerminalSession (#4360)", () => {
  it("ends a session and answers ok once nothing of it is left", async () => {
    const host = hostWith([false, true]);
    expect(await closeTerminalSession(host, REQUEST)).toEqual({ ok: true });
    expect(host.endAndCloseCell.mock.calls).toEqual([[ID]]);
  });

  it("answers ok for a session already gone, and ends nothing", async () => {
    const host = hostWith([true]);
    expect(await closeTerminalSession(host, REQUEST)).toEqual({ ok: true });
    expect(host.endAndCloseCell).not.toHaveBeenCalled();
  });

  it("ends nothing once the time for it has run out, also while it looked at what is left", async () => {
    const host = { ...hostWith([]), clock: EXPIRES_AT - 1 };
    const asleep = vi.fn(async () => {
      host.clock += 1;
      return false;
    });
    expect(await closeTerminalSession({ ...host, isGone: asleep, now: () => host.clock }, REQUEST)).toEqual({ ok: false, error: CLOSE_TOO_LATE_ERROR });
    expect(host.endAndCloseCell).not.toHaveBeenCalled();
  });

  it("answers ok for one already gone, however late", async () => {
    expect(await closeTerminalSession({ ...hostWith([true]), now: () => EXPIRES_AT + 1 }, REQUEST)).toEqual({ ok: true });
  });

  it("does not report one that tmux still holds as closed", async () => {
    expect(await closeTerminalSession(hostWith([false, true], false), REQUEST)).toEqual({ ok: false, error: CLOSE_UNCONFIRMED_ERROR });
  });

  it("does not report one as closed when its end cannot be confirmed", async () => {
    expect(await closeTerminalSession(hostWith([false, false]), REQUEST)).toEqual({ ok: false, error: CLOSE_UNCONFIRMED_ERROR });
  });
});
