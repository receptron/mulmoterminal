// @vitest-environment node
// The real persist chain against a real file: an idle session reaped by this instance must keep its
// change time on disk when ANOTHER session's flag change persists afterwards. The reap is played by
// deleting the record, which is all teardown does to `activity` for an idle session.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome";

// Before the registry is loaded: it fixes ~/.mulmoterminal from os.homedir() at import.
const home = takeScratchHome("activity-persist-reap-");
const { activity, claimActivityOwnership, persistActivityState } = await import("../../../../server/session/registry.js");
const { whenSessionStatePersisted } = await import("../../../../server/session/reaping/persist-drain.js");
afterAll(() => home.release());

const REAPED = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const notHidden = () => false;

const setOwned = (id: string, record: { working: boolean; waiting: boolean; event: string; at: number }) => {
  activity.set(id, record);
  claimActivityOwnership(id);
  persistActivityState(notHidden);
};

const onDisk = (): Record<string, unknown> => JSON.parse(readFileSync(path.join(home.path, ".mulmoterminal", "activity-state.json"), "utf8"));

describe("an idle session reaped before another session persists", () => {
  it("keeps the reaped session's change time in activity-state.json", async () => {
    setOwned(REAPED, { working: false, waiting: false, event: "Stop", at: 1000 });
    setOwned(OTHER, { working: true, waiting: false, event: "UserPromptSubmit", at: 2000 });
    await whenSessionStatePersisted();

    activity.delete(REAPED);
    setOwned(OTHER, { working: false, waiting: false, event: "Stop", at: 3000 });
    await whenSessionStatePersisted();

    expect(onDisk()).toEqual({
      [REAPED]: { working: false, waiting: false, event: "Stop", at: 1000 },
      [OTHER]: { working: false, waiting: false, event: "Stop", at: 3000 },
    });
  });
});
