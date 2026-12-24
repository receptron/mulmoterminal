// @vitest-environment node
// Which sessions are working only because the file from before this server says so (#4230).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome";

const idOf = (n: number): string => `11111111-2222-4333-8444-55555555556${String(n)}`;
const [WORKING, UNTIMED, WAITING, HEARD_FIRST] = [idOf(1), idOf(2), idOf(3), idOf(4)];
const home = takeScratchHome("restored-working-");
mkdirSync(path.join(home.path, ".mulmoterminal"), { recursive: true });
writeFileSync(
  path.join(home.path, ".mulmoterminal", "activity-state.json"),
  JSON.stringify({
    [WORKING]: { working: true, at: 1000 },
    [UNTIMED]: { working: true },
    [WAITING]: { working: false, waiting: true, event: "Stop", at: 1000 },
    [HEARD_FIRST]: { working: true, at: 1000 },
  }),
);
const { noteTurnHeard, restoredWorkingAt } = await import("../../../../server/session/activity/restored-working.js");
noteTurnHeard(HEARD_FIRST);
const { activityStateHydrated } = await import("../../../../server/session/registry.js");
await activityStateHydrated;
afterAll(() => home.release());

it("knows the ones the file had working, and since when", () => {
  expect([WORKING, UNTIMED, WAITING].map(restoredWorkingAt)).toEqual([1000, 0, null]);
});

it("does not count one that was heard before the file was read", () => {
  expect(restoredWorkingAt(HEARD_FIRST)).toBeNull();
});

it("forgets one at its first word", () => {
  noteTurnHeard(WORKING);
  expect(restoredWorkingAt(WORKING)).toBeNull();
});
