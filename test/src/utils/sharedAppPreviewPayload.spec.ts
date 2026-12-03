// The preview payload, as the pane reads it back.
//
// Narrowing is what stands between a shape decided in `@receptron/sharedapp` and a pane that draws
// the wrong thing without failing. The capability half is the one with teeth: every flag floors to
// FALSE, so a renamed or missing field takes a control away rather than offering one the rules will
// refuse — and a control drawn on a permission nobody holds is the exact mismatch the whole viewer
// mechanism exists to prevent.
import { describe, it, expect } from "vitest";
import { asPayload } from "../../../src/utils/sharedAppPreviewPayload";

const page = (over: Record<string, unknown> = {}) => ({ id: "desk", html: "<h1>Desk</h1>", audience: "member", ...over });

describe("the preview payload", () => {
  it("carries a member page's viewer through, rebuilt field by field", () => {
    const viewer = {
      me: "desk@gym.jp",
      can: { bookings: { transitionAny: true, assignees: ["a@x.jp"], assigneeField: "coach", withdrawFrom: ["requested"] } },
    };
    const parsed = asPayload({ aid: "a", pages: [page({ viewer })] });
    expect(parsed?.pages[0]?.viewer).toEqual({
      me: "desk@gym.jp",
      can: {
        bookings: {
          cid: "bookings",
          transitionAny: true,
          transitionOwn: false,
          assign: false,
          assignees: ["a@x.jp"],
          assigneeField: "coach",
          withdrawFrom: ["requested"],
          withdrawAny: false,
          sealed: [],
          // The fields a submitter may CORRECT in their own row, per status. Empty here and still
          // written out, for the reason every other field in this fixture is: the rebuild is field
          // by field, so a key the payload stops carrying is a control the preview stops drawing
          // while the published page goes on drawing it.
          correctFrom: {},
          correctAny: false,
          frozen: [],
        },
      },
    });
  });

  it("carries the WRITER's delete, which is the staff half of a withdrawal", () => {
    // A different permission from `withdrawFrom` rather than a wider setting of it: that one is the
    // statuses a submitter may take their OWN row away from, and this is the role. Left out of this
    // rebuild, a staff page previewed without the delete control the published page draws — which
    // is the preview/production divergence the one-parent change removed.
    const viewer = { me: "desk@gym.jp", can: { names: { withdrawAny: true } } };
    const parsed = asPayload({ aid: "a", pages: [page({ viewer })] });
    expect(parsed?.pages[0]?.viewer?.can.names).toEqual({
      cid: "names",
      transitionAny: false,
      transitionOwn: false,
      assign: false,
      assignees: [],
      withdrawFrom: [],
      withdrawAny: true,
      sealed: [],
      correctFrom: {},
      correctAny: false,
      frozen: [],
    });
  });

  it("carries the SEAL, so the pane does not offer a delete the rules refuse", () => {
    // `withdrawAny` says "any row" and the rules mean "any row the RECORD has not sealed"
    // (`sealedNow` refuses the owner too). Dropped here, the pane draws a delete on a closed topic
    // and the author finds out from production — the preview/production divergence this rebuild
    // exists to prevent, in the direction that matters.
    //
    // A NON-EMPTY list on purpose: the neighbouring assertions would pass just as well against a
    // field that is always `[]`, which is what a forgotten key looks like.
    const viewer = { me: "desk@gym.jp", can: { topics: { withdrawAny: true, sealed: ["closed"] } } };
    const parsed = asPayload({ aid: "a", pages: [page({ viewer })] });
    expect(parsed?.pages[0]?.viewer?.can.topics?.sealed).toEqual(["closed"]);
  });

  it("floors every permission to false, so a renamed field removes a control rather than inventing one", () => {
    // The direction matters. A page handed `transitionAny: true` for a permission the reader does
    // not hold draws a button the rules refuse — a refusal that names nothing, to somebody who did
    // what the page told them to.
    const parsed = asPayload({ aid: "a", pages: [page({ viewer: { me: "x@y.jp", can: { bookings: { transitionAnyy: true, assign: "yes" } } } })] });
    const can = parsed?.pages[0]?.viewer?.can.bookings;
    expect(can?.transitionAny).toBe(false);
    expect(can?.assign).toBe(false);
    expect(can?.assignees).toEqual([]);
    expect(can?.assigneeField).toBeUndefined();
  });

  it("keeps the cid from the KEY, so an entry cannot claim to be another collection", () => {
    const parsed = asPayload({ aid: "a", pages: [page({ viewer: { me: "x@y.jp", can: { bookings: { cid: "payments", transitionAny: true } } } })] });
    expect(parsed?.pages[0]?.viewer?.can.bookings?.cid).toBe("bookings");
  });

  it("leaves a page with no viewer WITHOUT one, rather than inventing an empty answer", () => {
    // An invented `{ me: null, can: {} }` is precisely the bug this change removes: it draws a page
    // with no buttons and says nothing about why. Absent, the pane uses the public parent.
    const parsed = asPayload({ aid: "a", pages: [page()] });
    expect(parsed?.pages[0]).not.toHaveProperty("viewer");
    // And a `viewer` with no `can` is not a viewer either.
    expect(asPayload({ aid: "a", pages: [page({ viewer: { me: "x@y.jp" } })] })?.pages[0]).not.toHaveProperty("viewer");
  });

  it("reads no address as null, never as an empty string", () => {
    // `""` would equal an empty `assigneeField` on a record, which is how a reader with no address
    // ends up holding somebody's row.
    const parsed = asPayload({ aid: "a", pages: [page({ viewer: { me: "", can: {} } })] });
    expect(parsed?.pages[0]?.viewer?.me).toBeNull();
  });

  it("drops a page whose audience is not one of the three", () => {
    expect(asPayload({ aid: "a", pages: [page({ audience: "staff" })] })?.pages).toEqual([]);
  });

  it("carries the article collection, which is the only cid `view.open` may name", () => {
    expect(asPayload({ aid: "a", articleCid: "articles", pages: [page()] })?.articleCid).toBe("articles");
  });

  it("leaves it ABSENT rather than empty on an app that publishes no articles", () => {
    // "" is a collection id nothing declares, and the parent compares this against the cid a page
    // names. Absent refuses every `open` — which is right, there is no such page to reach — where a
    // floor of "" would be a value that happens to match nothing, for as long as that holds.
    for (const bad of [undefined, "", 7, null, {}]) {
      expect("articleCid" in (asPayload({ aid: "a", articleCid: bad, pages: [] }) ?? {})).toBe(false);
    }
  });

  it("carries the collections a page may page, and leaves them ABSENT when there are none", () => {
    // Absent, the parent refuses every `view.page` by name; `[]` would mean the same and read as a
    // claim. A non-string entry is dropped rather than offered as a collection name.
    expect(asPayload({ aid: "a", pages: [page({ paged: ["msg-index", 7, null] })] })?.pages[0]?.paged).toEqual(["msg-index"]);
    for (const bad of [undefined, [], "msg-index", [7], {}]) {
      expect(asPayload({ aid: "a", pages: [page({ paged: bad })] })?.pages[0]).not.toHaveProperty("paged");
    }
  });

  it("carries a page's seats left, keeping a full collection's 0 and dropping what is not a count", () => {
    const seats = (value: unknown) => asPayload({ aid: "a", pages: [page({ seats: value })] })?.pages[0];
    expect(seats({ entries: 3, rooms: 0, a: -1, b: 1.5, c: "2", d: null })?.seats).toEqual({ entries: 3, rooms: 0 });
    // A map whose every count was unreadable is still the server's answer: the page counts, and knows none yet.
    expect(seats({})?.seats).toEqual({});
    // Any whole number the package's `seatsOf` would hand the published page, past the safe range too.
    expect(seats({ entries: Number.MAX_SAFE_INTEGER + 2 })?.seats).toEqual({ entries: Number.MAX_SAFE_INTEGER + 2 });
    for (const bad of [undefined, null, 3, "3", [3]]) {
      expect(seats(bad)).not.toHaveProperty("seats");
    }
  });

  it("answers a payload it cannot read at all with null, rather than throwing", () => {
    expect(asPayload("nope")).toBeNull();
    expect(asPayload({})?.pages).toEqual([]);
  });
});
