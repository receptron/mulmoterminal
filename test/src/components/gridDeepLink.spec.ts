import { describe, it, expect } from "vitest";
import type { LocationQuery } from "vue-router";
import {
  deepLinkTarget,
  followLinkedCell,
  gridDeepLinkOf,
  queryWithoutDeepLink,
  startFollowing,
  type FollowedCell,
  type GridDeepLink,
} from "../../../src/components/gridDeepLink";
import { PAGE_SIZE, type Cell, type GridState } from "../../../src/components/gridTabs";

const cell = (uid: number, session: string | null, remoteHost?: string): Cell => ({
  id: `c${uid}`,
  uid,
  session,
  cwd: null,
  ...(remoteHost === undefined ? {} : { remoteHost }),
});

const link = (host: string | null, session: string | null): GridDeepLink => ({ valid: true, host, session });

describe("gridDeepLinkOf", () => {
  it("is null when the query names neither key", () => {
    expect(gridDeepLinkOf({})).toBeNull();
    expect(gridDeepLinkOf({ cwd: "/p", hosts: "wsl", sessions: "s1" })).toBeNull();
  });
  it("reads both keys", () => {
    expect(gridDeepLinkOf({ host: "wsl", session: "s1" })).toEqual(link("wsl", "s1"));
  });
  it("reads a missing host as this machine and a missing session as the host's first cell", () => {
    expect(gridDeepLinkOf({ session: "s1" })).toEqual(link(null, "s1"));
    expect(gridDeepLinkOf({ host: "wsl" })).toEqual(link("wsl", null));
  });
  it("reads an empty value or a bare key as not given, while still being a link", () => {
    const cases: LocationQuery[] = [{ host: "" }, { host: null }, { host: "", session: "" }, { session: null }];
    cases.forEach((query) => expect(gridDeepLinkOf(query)).toEqual(link(null, null)));
    expect(gridDeepLinkOf({ host: "wsl", session: "" })).toEqual(link("wsl", null));
  });
  it("refuses a key given twice rather than taking one of the values", () => {
    expect(gridDeepLinkOf({ host: ["wsl", "lx"] })).toEqual({ valid: false });
    expect(gridDeepLinkOf({ host: "wsl", session: ["s1", "s2"] })).toEqual({ valid: false });
    expect(gridDeepLinkOf({ session: [] })).toEqual({ valid: false });
  });
  it("reads every single value as itself, whatever word it is", () => {
    ["repeated", "valid", "null", "undefined", "true"].forEach((word) => {
      expect(gridDeepLinkOf({ host: word })).toEqual(link(word, null));
      expect(gridDeepLinkOf({ session: word })).toEqual(link(null, word));
    });
  });
  it("keeps a host that no config could hold, which then simply matches nothing", () => {
    expect(gridDeepLinkOf({ host: "Not A Host/../x" })).toEqual(link("Not A Host/../x", null));
  });
});

describe("deepLinkTarget", () => {
  const ordered = [
    cell(5, null),
    cell(1, "local-1"),
    cell(9, "wsl-1", "wsl"),
    cell(2, "wsl-2", "wsl"),
    cell(3, "lx-1", "lx"),
    cell(4, "shared", "lx"),
    cell(7, "shared"),
  ];

  it("finds the cell of that session on that host", () => {
    expect(deepLinkTarget(link("wsl", "wsl-2"), ordered)).toBe(2);
    expect(deepLinkTarget(link(null, "local-1"), ordered)).toBe(1);
  });
  it("tells one session id on two hosts apart by the host", () => {
    expect(deepLinkTarget(link("lx", "shared"), ordered)).toBe(4);
    expect(deepLinkTarget(link(null, "shared"), ordered)).toBe(7);
  });
  it("goes nowhere when the session is on another host than the link names", () => {
    expect(deepLinkTarget(link("lx", "wsl-1"), ordered)).toBeNull();
    expect(deepLinkTarget(link(null, "wsl-1"), ordered)).toBeNull();
    expect(deepLinkTarget(link("wsl", "local-1"), ordered)).toBeNull();
  });
  it("takes the host's first cell in the given order when no session is named", () => {
    expect(deepLinkTarget(link("wsl", null), ordered)).toBe(9);
    expect(deepLinkTarget(link("wsl", null), [...ordered].reverse())).toBe(2);
    expect(deepLinkTarget(link("lx", null), ordered)).toBe(3);
    expect(deepLinkTarget(link(null, null), ordered)).toBe(5);
  });
  it("goes nowhere for a host or session the grid does not hold", () => {
    expect(deepLinkTarget(link("gone", null), ordered)).toBeNull();
    expect(deepLinkTarget(link("wsl", "gone"), ordered)).toBeNull();
    expect(deepLinkTarget(link(null, "gone"), ordered)).toBeNull();
    expect(deepLinkTarget(link("wsl", null), [])).toBeNull();
  });
  it("goes nowhere for a refused link, even where a cell would match its values", () => {
    expect(deepLinkTarget({ valid: false }, ordered)).toBeNull();
  });
  it("reads an empty remoteHost on a stored cell as this machine", () => {
    expect(deepLinkTarget(link(null, "x"), [cell(8, "x", "")])).toBe(8);
    expect(deepLinkTarget(link("", "x"), [cell(8, "x", "")])).toBeNull();
  });
});

describe("queryWithoutDeepLink", () => {
  it("drops the link's keys and keeps every other", () => {
    expect(queryWithoutDeepLink({ host: "wsl", session: "s1", cwd: "/p", tag: ["a", "b"] })).toEqual({ cwd: "/p", tag: ["a", "b"] });
    expect(queryWithoutDeepLink({ host: ["a", "b"], session: null })).toEqual({});
    expect(queryWithoutDeepLink({})).toEqual({});
  });
  it("leaves the query it was given alone", () => {
    const query: LocationQuery = { host: "wsl", cwd: "/p" };
    queryWithoutDeepLink(query);
    expect(query).toEqual({ host: "wsl", cwd: "/p" });
  });
});

describe("followLinkedCell", () => {
  // Two pages: uids 0..PAGE_SIZE+1, page 0 holding the first PAGE_SIZE in the order given.
  const uids = Array.from({ length: PAGE_SIZE + 2 }, (_, uid) => uid);
  const grid = (page: number, expanded: number | null = null, sortMode: GridState["sortMode"] = "auto"): GridState => ({
    cells: uids.map((uid) => cell(uid, `s${uid}`)),
    expanded,
    page,
    nextUid: uids.length,
    sortMode,
  });
  const last = uids[uids.length - 1];
  const lastFirst = [last, ...uids.slice(0, -1)];
  const following = (state: GridState): FollowedCell => {
    const follow = startFollowing(last, state);
    if (follow === null) throw new Error("expected to follow");
    return follow;
  };

  it("starts only in a sorted, tiled grid", () => {
    expect(startFollowing(last, grid(1))).toEqual({ uid: last, page: 1, layout: expect.any(String) });
    expect(startFollowing(last, grid(1, null, "priority"))).not.toBeNull();
    expect(startFollowing(last, grid(1, null, "manual"))).toBeNull();
    expect(startFollowing(last, grid(1, last))).toBeNull();
  });
  it("brings back the page a reorder carried the cell to, and keeps following it", () => {
    const state = grid(1);
    const step = followLinkedCell(following(state), state, lastFirst);
    expect(step.state.page).toBe(0);
    expect(step.follow).toEqual({ ...following(state), page: 0 });
    expect(step.state.cells).toBe(state.cells);
  });
  it("changes nothing while the cell is still on its page", () => {
    const state = grid(1);
    const step = followLinkedCell(following(state), state, uids);
    expect(step.state).toBe(state);
    expect(step.follow).toEqual(following(state));
  });
  it("stops once the user paged, even when the cell left the page", () => {
    const state = grid(0);
    expect(followLinkedCell({ ...following(grid(1)) }, state, uids)).toEqual({ follow: null, state });
  });
  it("stops once something is enlarged", () => {
    const state = grid(1, 3);
    expect(followLinkedCell(following(grid(1)), state, lastFirst)).toEqual({ follow: null, state });
  });
  it("keeps following when the enlarged uid names no cell, which reads as not zoomed", () => {
    expect(followLinkedCell(following(grid(1)), grid(1, 999), lastFirst).state.page).toBe(0);
  });
  it("stops when a cell is added, closed or moved, even when the order shown is unchanged", () => {
    const linked = grid(1);
    const added: GridState = { ...linked, cells: [...linked.cells, cell(99, "s99")] };
    const closed: GridState = { ...linked, cells: linked.cells.filter((c) => c.uid !== 0) };
    const moved: GridState = { ...linked, cells: [linked.cells[1], linked.cells[0], ...linked.cells.slice(2)] };
    [added, closed, moved].forEach((state) => expect(followLinkedCell(following(linked), state, lastFirst)).toEqual({ follow: null, state }));
  });
  it("stops when another sort is chosen", () => {
    const state = grid(1, null, "priority");
    expect(followLinkedCell(following(grid(1)), state, lastFirst)).toEqual({ follow: null, state });
  });
  it("stops once the cell is gone from the order", () => {
    const state = grid(1);
    expect(followLinkedCell(following(state), state, uids.slice(0, -1))).toEqual({ follow: null, state });
  });
});
