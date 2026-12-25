// @vitest-environment node
// A line for a session that runs with no terminal here, as after a restart (#4308): it waits, and is not given up.
import { expect, it, vi } from "vitest";
import { InputBlockedError } from "../../../server/backends/remoteHost/terminalInput.js";
import { DELIVERY_ATTEMPTS, deliverWhenFree, until } from "../../../server/routes/deliverWhenFree.js";

async function delivered(openAfter: number, endsAfter: number, isBlockedFirst = false): Promise<{ slept: number; sent: string[] }> {
  let slept = 0;
  let isBlocked = isBlockedFirst;
  const send = vi.fn<(session: string, text: string) => Promise<void>>(async () => {
    if (isBlocked) throw new InputBlockedError();
  });
  const deps = {
    send,
    textLeft: () => false,
    // One that a dialog holds at first loses its terminal only after that.
    runsUnopened: () => slept < openAfter && !(isBlockedFirst && slept === 0),
    openQuestion: async () => null,
    permissionPending: () => false,
    sleep: async () => {
      slept += 1;
      isBlocked = false;
    },
  };
  await deliverWhenFree(
    deps,
    "starter",
    "it was merged",
    until(() => slept >= endsAfter),
    "spec",
  );
  return { slept, sent: send.mock.calls.map(([, text]) => text) };
}

it("waits for longer than a line is offered to an open one, until somebody opens it", async () => {
  const long = DELIVERY_ATTEMPTS * 3;
  expect(await delivered(long, Infinity)).toEqual({ slept: long, sent: ["it was merged"] });
});

it("stops once the session is gone, and does not wait for one that is open", async () => {
  expect(await delivered(Infinity, 2)).toEqual({ slept: 2, sent: [] });
  expect(await delivered(0, Infinity)).toEqual({ slept: 0, sent: ["it was merged"] });
});

it("waits as long for one that lost its terminal after a first attempt, and types the line once", async () => {
  const long = DELIVERY_ATTEMPTS * 3;
  expect(await delivered(long, Infinity, true)).toEqual({ slept: long, sent: ["it was merged", "it was merged"] });
});
