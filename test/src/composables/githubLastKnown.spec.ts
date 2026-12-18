import { describe, it, expect } from "vitest";
import { createLastKnown } from "../../../src/composables/lastKnown";
import { newestWins, withoutCells } from "../../../src/composables/githubLastKnown";

describe("newestWins", () => {
  it("keeps the answer of the read started last, whichever answers last", () => {
    const store = newestWins(createLastKnown<string>());
    const earlier = store.setterFor("k");
    const later = store.setterFor("k");
    later("later");
    earlier("earlier");
    expect(store.get("k")).toBe("later");
  });

  it("takes an earlier read's answer when nothing later has answered", () => {
    const store = newestWins(createLastKnown<string>());
    const earlier = store.setterFor("k");
    store.setterFor("k");
    earlier("earlier");
    expect(store.get("k")).toBe("earlier");
  });

  it("orders each key on its own", () => {
    const store = newestWins(createLastKnown<string>());
    const a = store.setterFor("a");
    store.setterFor("b")("b");
    a("a");
    expect([store.get("a"), store.get("b")]).toEqual(["a", "b"]);
  });
});

describe("withoutCells", () => {
  it("drops every card's cells and the mainline row, keeping the rest", () => {
    const cell = { session: "s", cwd: "/w", working: true, waiting: false };
    const card = { key: "k", column: "todo" as const, issue: null, pr: null, branch: null, cells: [cell] };
    expect(withoutCells([{ repo: "o/r", cards: [card], mainlineCells: [{ ...cell, branch: "main" }], unregistered: true }])).toEqual([
      { repo: "o/r", cards: [{ ...card, cells: [] }], unregistered: true },
    ]);
    expect(withoutCells([{ repo: "o/x", error: "gh failed" }])).toEqual([{ repo: "o/x", error: "gh failed" }]);
  });
});
