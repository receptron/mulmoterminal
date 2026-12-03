// @vitest-environment node
//
// Seats left in the preview (sharedapp#143): each page is told the seats its OWN audience's document
// names, from the counters as they stand, and a counter that cannot be read is left out — which the
// page reads as unknown, never as full (`0`) and never as open (the capacity).
import { describe, it, expect } from "vitest";
import type { PreviewPage } from "../../../../common/sharedAppPreview.js";
import { headlessInputsOf } from "../../../../server/backends/sharedApp/headlessInputs.js";
import { afterFirst, countersOf, seatPages, type AudienceDocs } from "../../../../server/backends/sharedApp/previewSeats.js";

const page = (id: string, audience: PreviewPage["audience"]): PreviewPage => ({ id, html: `<p>${id}</p>`, audience });
const PAGES = [page("signup", "public"), page("desk", "member"), page("mine", "roster")];

/** Visitors sign up for `entries`; staff keep `rooms`; the participant tier names no capacity. */
const DOCS: AudienceDocs = {
  publicConfig: { capacity: { entries: 8 } },
  plans: [
    { tier: "member", config: { capacity: { rooms: 2 } } },
    { tier: "roster", config: {} },
  ],
};

/** A counter store: present counters answer, `refused` ones reject, the rest are missing. */
const store = (counters: Record<string, unknown>, refused: string[] = []) => {
  const asked: string[] = [];
  const read = async (cid: string): Promise<unknown> => {
    asked.push(cid);
    if (refused.includes(cid)) throw new Error(`permission-denied: apps/app_1/counters/${cid}`);
    return Object.hasOwn(counters, cid) ? counters[cid] : null;
  };
  return { asked, read };
};

describe("the seats each previewed page is told", () => {
  it("are its own audience's capacities against the counters, and absent on a page that names none", async () => {
    const counters = store({ entries: { count: 5 }, rooms: { count: 2 } });
    const { pages, seatCids } = await seatPages(PAGES, DOCS, counters.read);
    const [signup, desk, mine] = pages;
    // Every capacity collection a page was handed, once — the counters the stream then follows.
    expect(seatCids).toEqual(["entries", "rooms"]);
    expect(signup?.seats).toEqual({ entries: 3 });
    expect(desk?.seats).toEqual({ rooms: 0 });
    expect(mine !== undefined && "seats" in mine).toBe(false);
  });

  it("read each counter once, however many pages name it", async () => {
    const counters = store({ entries: { count: 1 } });
    const shared: AudienceDocs = { ...DOCS, plans: [{ tier: "member", config: { capacity: { entries: 8 } } }] };
    await seatPages([...PAGES, page("desk-2", "member")], shared, counters.read);
    expect(counters.asked).toEqual(["entries"]);
  });

  it("leave out a counter that is missing, refused or malformed, rather than reading it as full or open", async () => {
    const counters = store({ rooms: { count: "2" } }, ["entries"]);
    const { pages, seatCids } = await seatPages(PAGES, DOCS, counters.read);
    const [signup, desk] = pages;
    // Followed even though unread now: a counter publish creates later can still move.
    expect(seatCids).toEqual(["entries", "rooms"]);
    expect(signup?.seats).toEqual({});
    expect(desk?.seats).toEqual({});
  });

  it("never name another audience's collections, and ignore a capacity that is not a positive whole number", async () => {
    const docs: AudienceDocs = { publicConfig: { capacity: { entries: 0, rooms: "2" } }, plans: [{ tier: "member", config: null }] };
    const counters = store({ entries: { count: 0 }, rooms: { count: 0 } });
    const seated = await seatPages(PAGES, docs, counters.read);
    expect(seated.pages.every((each) => !("seats" in each))).toBe(true);
    expect(seated.seatCids).toEqual([]);
    expect(counters.asked).toEqual([]);
  });

  it("read the counter at the app's own path", async () => {
    const asked: [string, string][] = [];
    const handle = { docs: { get: async (path: string, id: string) => (asked.push([path, id]), { count: 1 }) } };
    await countersOf(handle, "app_1")("entries");
    expect(asked).toEqual([["apps/app_1/counters", "entries"]]);
  });
});

describe("following a counter", () => {
  it("says nothing for the snapshot a listener opens with, and every move after it", () => {
    const moves: number[] = [];
    const listener = afterFirst(() => moves.push(moves.length));
    listener();
    expect(moves).toEqual([]);
    listener();
    listener();
    expect(moves).toEqual([0, 1]);
  });
});

describe("the headless run hands each page what the pane hands it", () => {
  it("carries a page's seats, and no key for a page with none", () => {
    const pages = [{ ...page("signup", "public"), seats: { entries: 3 } }, page("desk", "member")];
    const [signup, desk] = headlessInputsOf({ pages, datasets: {}, own: {}, submit: {} });
    expect(signup?.seats).toEqual({ entries: 3 });
    expect(desk !== undefined && "seats" in desk).toBe(false);
  });
});
