// Seats left on each previewed page (sharedapp#143): the capacity publish puts on the document that
// page's audience reads, against `apps/{aid}/counters/{cid}` as it stands now.
//
// The PAGE'S OWN document decides which collections it is told about — the public page from
// `config/public`, a tier page from its tier's projection — so the preview hands a page exactly the
// seats the published one would be handed, and no collection another audience reaches.
//
// Read once per preview, with the author's credentials, and never written. A counter that is
// missing, malformed or refused is left OUT, which the page reads as unknown: an app that has never
// been published has no counter, and its page must not be told it is full.
import { appCountersPath } from "@receptron/sharedapp";
import { readCapacities, seatsOf } from "@receptron/sharedapp/view";

import type { PreviewAudience, PreviewPage } from "../../../common/sharedAppPreview.js";

/** One counter document's data, or a rejection when it could not be read. */
export type ReadCounter = (cid: string) => Promise<unknown>;

/** `apps/{aid}/counters/{cid}`, read with whatever credentials `handle` holds. */
export const countersOf =
  (handle: { docs: { get: (collectionPath: string, id: string) => Promise<unknown> } }, aid: string): ReadCounter =>
  (cid) =>
    handle.docs.get(appCountersPath(aid), cid);

/** Every collection any page holds a capacity for, once. */
const capacityCids = (capacities: readonly Record<string, number>[]): string[] => [...new Set(capacities.flatMap((capacity) => Object.keys(capacity)))];

/** The counters, read in parallel; one that could not be read is absent rather than zero. */
const readCounters = async (cids: readonly string[], readCounter: ReadCounter): Promise<Record<string, unknown>> => {
  const read = await Promise.all(cids.map(async (cid) => ({ cid, data: await readCounter(cid).catch(() => undefined) })));
  return Object.fromEntries(read.filter((entry) => entry.data !== undefined && entry.data !== null).map((entry) => [entry.cid, entry.data]));
};

/** The documents each audience's page reads: `config/public`, and each tier's projection (null when
 *  the tier publishes nothing). */
export interface AudienceDocs {
  publicConfig: { capacity?: unknown };
  plans: readonly { tier: PreviewAudience; config: Record<string, unknown> | null }[];
}

/** The `capacity` on the document `audience`'s page reads — never another audience's. */
const capacityOf = (docs: AudienceDocs, audience: PreviewAudience): unknown => {
  if (audience === "public") return docs.publicConfig.capacity;
  return docs.plans.find((plan) => plan.tier === audience)?.config?.capacity;
};

/** Each page with the seats its own document names (unchanged when it names none), and every
 *  collection whose counter those seats came from — what the record stream follows (`previewWatch.ts`). */
export async function seatPages(
  pages: readonly PreviewPage[],
  docs: AudienceDocs,
  readCounter: ReadCounter,
): Promise<{ pages: PreviewPage[]; seatCids: string[] }> {
  const capacities = pages.map((page) => readCapacities(capacityOf(docs, page.audience)));
  const seatCids = capacityCids(capacities);
  const counters = await readCounters(seatCids, readCounter);
  const seated = pages.map((page, index) => {
    const capacity = capacities[index] ?? {};
    return Object.keys(capacity).length === 0 ? page : { ...page, seats: seatsOf(capacity, counters) };
  });
  return { pages: seated, seatCids };
}

/** A snapshot listener's callback for everything AFTER the first. `onSnapshot` answers at once with
 *  the document as it stands, which the preview just read; only a later one is a counter that moved. */
export const afterFirst = (moved: () => void): (() => void) => {
  const state = { seen: false };
  return () => {
    if (state.seen) moved();
    state.seen = true;
  };
};
