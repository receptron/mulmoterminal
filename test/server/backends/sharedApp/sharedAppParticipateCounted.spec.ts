// @vitest-environment node
//
// A participant's submit into a collection that declares `capacity`, end to end through the tool:
// the row, its mirror and the seat counter's step go out in ONE transaction, and nothing goes out
// when there is no seat or no counter. The rules refuse a create that does not step the counter, so
// a host that dropped the step would be refused on every submit — and one that stepped it outside
// the transaction could be refused after the row's claim had already been judged.
import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { setFirestoreAccessor, setSharedCollectionsSupport } from "@mulmoclaude/core/collection/server";
import { useSharedApp } from "../../../../server/infra/tools/use-shared-app-tool.js";
import { isRecord } from "../../../../common/isRecord.js";
import { AID, bookingsPath, freshBag, ME, publishApp, slotsPath, type Bag } from "../../../support/participateHarness.js";
import { makeTempDir } from "../../../support/tempDir";

// The harness's own shape for this bag (see sharedAppParticipateWrites.spec.ts): `docs` is filled
// by `freshBag`, which needs the bag first.
const bag = vi.hoisted(
  () =>
    ({
      batched: [],
      batchFails: false,
      batchRefusals: 0,
      batchBreaks: 0,
      capped: [],
      breakQuery: new Set<string>(),
      denyQuery: new Set<string>(),
      queryable: new Map(),
      listeners: [],
    }) as unknown as Bag,
);

vi.mock("firebase/firestore", async () => (await import("../../../support/participateHarness.js")).firestoreMock(bag));
vi.mock("../../../../server/backends/remoteHost/session.js", () => ({ currentFirestore: () => ({}) }));

const countersPath = `apps/${AID}/counters`;
const submit = (): Promise<string> => useSharedApp({ action: "submit", slug: "sakura", cid: "bookings", values: { slot: "10:00" } });

/** Publish the app, open the slot, and put `capacity` on the APP DOCUMENT — the rules' own source. */
function publishCounted(capacity: number | undefined): void {
  publishApp(bag);
  bag.docs.put(slotsPath, "10:00", { state: "open" });
  const app = bag.docs.store.get("apps")?.get(AID) ?? {};
  const collections = isRecord(app.collections) ? app.collections : {};
  const bookings = isRecord(collections.bookings) ? collections.bookings : {};
  bag.docs.put("apps", AID, { ...app, collections: { ...collections, bookings: { ...bookings, ...(capacity === undefined ? {} : { capacity }) } } });
}

describe("useSharedApp submit — a collection that counts its rows", () => {
  beforeAll(() => {
    setSharedCollectionsSupport(true);
    setFirestoreAccessor(() => ({ docs: bag.docs, email: ME.email, uid: ME.uid }));
  });

  beforeEach(() => {
    freshBag(bag);
    process.env.MULMOTERMINAL_HOME = makeTempDir("mt-participate-counted-");
  });

  it("writes the row, its mirror and the seat in one transaction, and says a seat was taken", async () => {
    publishCounted(2);
    bag.docs.put(countersPath, "bookings", { count: 1, last: "09:00" });
    const said = await submit();
    expect(bag.batched.map((op) => op.split(" ").slice(0, 2).join(" "))).toEqual([
      `set ${bookingsPath}/10:00`,
      `update ${slotsPath}/10:00`,
      `update ${countersPath}/bookings`,
    ]);
    expect(bag.batched[2]).toBe(`update ${countersPath}/bookings {"count":2,"last":"10:00"}`);
    expect(said).toContain("took one of those seats");
  });

  it("writes nothing and says full when no seat is left", async () => {
    publishCounted(2);
    bag.docs.put(countersPath, "bookings", { count: 2, last: "09:30" });
    const said = await submit();
    expect(bag.batched).toEqual([]);
    expect(said).toContain("has no seat left");
  });

  it("writes nothing and names the missing counter as the host's problem, not a retry", async () => {
    publishCounted(2);
    const said = await submit();
    expect(bag.batched).toEqual([]);
    expect(said).toContain("Not submitted (host): no-seat-counter");
  });

  it("steps nothing in a collection that does not count", async () => {
    publishCounted(undefined);
    bag.docs.put(countersPath, "bookings", { count: 0 });
    const said = await submit();
    expect(bag.batched.some((op) => op.includes(countersPath))).toBe(false);
    expect(bag.batched.some((op) => op.startsWith(`set ${bookingsPath}/10:00`))).toBe(true);
    expect(said).not.toContain("seats");
  });
});
