// @vitest-environment node
//
// The roster's store creates through core's `docs.create`, which knows nothing of `capacity`. The
// wrapper decides which creates take the counted transaction; these pin that decision both ways —
// a counted collection must never reach core's plain create (the rules refuse it), and an
// uncounted one must never pay for the transaction.
import { describe, expect, it } from "vitest";
import type { FirestoreDocs } from "@mulmoclaude/core/collection/server";
import { countedDocs, type CommitCounted } from "../../../../server/backends/collections/sharedCollections.js";
import type { CountedCreate } from "../../../../server/backends/sharedApp/countedCreate.js";

const ITEMS = "apps/a1/collections/seats/items";

interface Recorded {
  docs: FirestoreDocs;
  plainCreates: string[][];
  appReads: number;
  counted: CountedCreate[];
  commit: CommitCounted;
}

/** Core's adapter as the wrapper sees it, recording what reached it. */
function harness(appDoc: unknown, answer: "created" | "taken" = "created"): Recorded {
  const recorded: Recorded = {
    plainCreates: [],
    appReads: 0,
    counted: [],
    commit: async (create) => {
      recorded.counted.push(create);
      return answer;
    },
    docs: {
      list: async () => [],
      get: async () => {
        recorded.appReads += 1;
        if (appDoc instanceof Error) throw appDoc;
        return appDoc;
      },
      set: async () => undefined,
      create: async (path, id) => {
        recorded.plainCreates.push([path, id]);
        return true;
      },
      delete: async () => true,
      watch: () => () => undefined,
      timestamp: () => null,
    },
  };
  return recorded;
}

const counted = { collections: { seats: { capacity: 3 } } };
const failure = (message: string, code: string): Error => Object.assign(new Error(message), { code });

describe("countedDocs", () => {
  it("steps the seat counter for a create into a counted collection", async () => {
    const run = harness(counted);
    expect(await countedDocs(run.docs, run.commit).create(ITEMS, "r1", { name: "x" })).toBe(true);
    expect(run.plainCreates).toEqual([]);
    expect(run.counted).toEqual([{ aid: "a1", cid: "seats", itemsPath: ITEMS, id: "r1", record: { name: "x" }, capacity: 3, checkHeld: true }]);
  });

  it("answers false, like core, when the id is already held", async () => {
    const run = harness(counted, "taken");
    expect(await countedDocs(run.docs, run.commit).create(ITEMS, "r1", {})).toBe(false);
  });

  it("leaves an uncounted collection to core's create", async () => {
    const run = harness({ collections: { seats: {} } });
    expect(await countedDocs(run.docs, run.commit).create(ITEMS, "r1", {})).toBe(true);
    expect(run.plainCreates).toEqual([[ITEMS, "r1"]]);
    expect(run.counted).toEqual([]);
  });

  it("leaves every path that is not an app's records to core, without reading the app", async () => {
    const run = harness(counted);
    await countedDocs(run.docs, run.commit).create("apps/a1/counters", "seats", { count: 0 });
    expect(run.plainCreates).toEqual([["apps/a1/counters", "seats"]]);
    expect(run.appReads).toBe(0);
    expect(run.counted).toEqual([]);
  });

  it("lets the rules decide when this reader may not see the app document", async () => {
    const run = harness(failure("Missing or insufficient permissions.", "permission-denied"));
    expect(await countedDocs(run.docs, run.commit).create(ITEMS, "r1", {})).toBe(true);
    expect(run.plainCreates).toEqual([[ITEMS, "r1"]]);
  });

  it("reports any other failure to read the app document as itself, and writes nothing", async () => {
    const run = harness(failure("offline", "unavailable"));
    await expect(countedDocs(run.docs, run.commit).create(ITEMS, "r1", {})).rejects.toThrow("offline");
    expect(run.plainCreates).toEqual([]);
    expect(run.counted).toEqual([]);
  });

  it("refuses a ceiling the rules cannot use, and writes nothing", async () => {
    const run = harness({ collections: { seats: { capacity: 1.5 } } });
    await expect(countedDocs(run.docs, run.commit).create(ITEMS, "r1", {})).rejects.toThrow(/not a positive whole number/);
    expect(run.plainCreates).toEqual([]);
    expect(run.counted).toEqual([]);
  });
});
