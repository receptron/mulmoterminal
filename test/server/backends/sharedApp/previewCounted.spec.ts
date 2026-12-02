// @vitest-environment node
//
// The author's preview never writes into a collection the DEPLOYED app counts: the row would take a
// real seat, and the undo (or a headless run's clean-up) deletes the row without giving it back.
// Both directions, and the two ways the read of the app document can go wrong.
import { describe, expect, it } from "vitest";
import { countedRefusal } from "../../../../server/backends/sharedApp/previewWrite.js";

const reading = (appDoc: unknown) => ({ get: async () => appDoc });
const failing = (code: string) => ({
  get: async (): Promise<unknown> => {
    throw Object.assign(new Error(`read failed (${code})`), { code });
  },
});

describe("countedRefusal", () => {
  it("refuses a collection the deployed app counts, naming the ceiling", async () => {
    expect(await countedRefusal(reading({ collections: { seats: { capacity: 20 } } }), "a1", "seats")).toContain("counted: 'seats' takes at most 20 rows");
  });

  it("lets an uncounted collection through", async () => {
    expect(await countedRefusal(reading({ collections: { seats: {} } }), "a1", "seats")).toBeNull();
    expect(await countedRefusal(reading(null), "a1", "seats")).toBeNull();
  });

  it("refuses a ceiling the rules cannot use", async () => {
    expect(await countedRefusal(reading({ collections: { seats: { capacity: 2.5 } } }), "a1", "seats")).toMatch(/not a positive whole number/);
  });

  it("leaves the decision to the rules when the read is refused", async () => {
    expect(await countedRefusal(failing("permission-denied"), "a1", "seats")).toBeNull();
  });

  it("stops on any other failure to read, saying nothing was written", async () => {
    expect(await countedRefusal(failing("unavailable"), "a1", "seats")).toMatch(/could not read apps\/a1 .*Nothing was written/);
  });
});
