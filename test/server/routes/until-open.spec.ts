// @vitest-environment node
// A line for a session that runs with no terminal here, as after a restart (#4308): it waits, and is not given up.
import { expect, it } from "vitest";
import { DELIVERY_ATTEMPTS, untilOpen } from "../../../server/routes/deliverWhenFree.js";

async function sleepsUntil(isOver: (slept: number) => { open: boolean; ended: boolean }): Promise<number> {
  let slept = 0;
  await untilOpen(
    () => isOver(slept).open,
    () => isOver(slept).ended,
    async () => {
      slept += 1;
    },
  );
  return slept;
}

it("waits for longer than a line is offered to an open one, until somebody opens it", async () => {
  const long = DELIVERY_ATTEMPTS * 3;
  expect(await sleepsUntil((slept) => ({ open: slept >= long, ended: false }))).toBe(long);
});

it("stops once the session is gone, and does not wait for one that is open", async () => {
  expect(await sleepsUntil((slept) => ({ open: false, ended: slept >= 2 }))).toBe(2);
  expect(await sleepsUntil(() => ({ open: true, ended: false }))).toBe(0);
});
