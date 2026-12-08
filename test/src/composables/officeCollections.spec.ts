// Office mode's collections: what the list response is read as, and where opening one goes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const browseGotoDetail = vi.fn();
const browseGotoIndex = vi.fn();
vi.mock("../../../src/composables/useCollectionBrowse", () => ({ browseGotoDetail, browseGotoIndex }));

const { officeCollectionRows, useOfficeCollections } = await import("../../../src/composables/officeCollections");

const answer = (body: unknown, ok = true): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body })),
  );
};

beforeEach(() => {
  browseGotoDetail.mockReset();
  browseGotoIndex.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("officeCollectionRows", () => {
  it("keeps the collections in the list's order and leaves the feeds out", () => {
    const body = {
      collections: [
        { slug: "clients", title: "Clients", icon: "people", source: "project" },
        { slug: "a-show", title: "A Show", icon: "podcasts", source: "feed" },
        { slug: "tasks", title: "Tasks" },
      ],
    };
    expect(officeCollectionRows(body)).toEqual([
      { slug: "clients", title: "Clients", icon: "people" },
      { slug: "tasks", title: "Tasks", icon: "" },
    ]);
  });

  it("drops an entry that names no slug or title, and answers null for a body that is not the list", () => {
    expect(officeCollectionRows({ collections: [{ slug: "x" }, null, "y"] })).toEqual([]);
    expect(officeCollectionRows({ error: "no" })).toBeNull();
    expect(officeCollectionRows(null)).toBeNull();
  });
});

describe("useOfficeCollections", () => {
  it("reads the workspace's list, naming no project", async () => {
    answer({ collections: [{ slug: "clients", title: "Clients", icon: "people" }] });
    const { collections, status, load } = useOfficeCollections();
    await load();
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("/api/collections/list");
    expect(status.value).toBe("ready");
    expect(collections.value.map((row) => row.slug)).toEqual(["clients"]);
  });

  it("says the list failed when the server refuses or the body is not the list", async () => {
    answer({}, false);
    const refused = useOfficeCollections();
    await refused.load();
    expect(refused.status.value).toBe("failed");
    answer({ nothing: true });
    const broken = useOfficeCollections();
    await broken.load();
    expect(broken.status.value).toBe("failed");
  });

  it("opens a collection, and the whole list, in the workspace whatever project the address names", () => {
    const { open, openAll } = useOfficeCollections();
    open({ slug: "clients", title: "Clients", icon: "" });
    expect(browseGotoDetail).toHaveBeenCalledWith("collection", "clients", null);
    openAll();
    expect(browseGotoIndex).toHaveBeenCalledWith("collection", null);
  });
});
