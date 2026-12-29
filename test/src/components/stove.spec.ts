import { describe, it, expect } from "vitest";
import { stoveOf, showsStove, type StoveRow } from "../../../src/components/stove";
import type { BurnerLevel } from "../../../src/components/burner";

const lit = (level: BurnerLevel, agents = 1) => ({ level, agents, sessionId: null });
const APP = { key: "acme/app", name: "Acme/App" };
const DOCS = { key: "acme/docs", name: "Acme/docs" };
const row = (uid: number, over: Partial<StoveRow> = {}): StoveRow => ({ uid, project: APP, status: "idle", burner: null, parked: false, ...over });
const working = (uid: number, level: BurnerLevel, over: Partial<StoveRow> = {}) => row(uid, { status: "working", burner: lit(level), ...over });
const only = (rows: StoveRow[], expandedUid: number | null = null) => {
  const projects = stoveOf(rows, expandedUid);
  expect(projects).toHaveLength(1);
  return projects[0];
};

describe("stoveOf — the burners", () => {
  it("has one per project, in the order the roster first shows them, and none for a row of no known project", () => {
    const rows = [row(1, { project: DOCS }), row(2), row(3, { project: DOCS }), row(4, { project: null })];
    expect(stoveOf(rows, null).map(({ key }) => key)).toEqual(["acme/docs", "acme/app"]);
  });

  it("is as hot as the project's hottest session, wherever that is in the list", () => {
    const levels: BurnerLevel[] = ["simmer", "cook", "burn"];
    levels.forEach((a) =>
      levels.forEach((b) => {
        const hotter = levels[Math.max(levels.indexOf(a), levels.indexOf(b))];
        expect(only([row(0), working(1, a), working(2, b)])?.burner?.level).toBe(hotter);
      }),
    );
  });

  it("is not lit when nothing runs, and shows what the project's sessions are at instead", () => {
    expect(only([row(1), row(2, { status: "done" })])).toMatchObject({ burner: null, status: "done", needsYou: false });
    expect(only([row(1)])).toMatchObject({ burner: null, status: "idle", needsYou: false });
  });

  it("needs the user while any session waits, a set-aside one too, and stays lit by the others", () => {
    expect(only([working(1, "burn"), row(2, { status: "blocked", parked: true })])).toMatchObject({ needsYou: true, burner: { level: "burn" } });
  });

  it("counts every session of the project and no other's, whatever each is at", () => {
    const rows = [working(1, "burn"), row(2, { parked: true }), row(3, { project: DOCS }), row(4, { status: "blocked" }), row(5, { project: null })];
    expect(stoveOf(rows, null).map(({ key, sessions }) => [key, sessions])).toEqual([
      ["acme/app", 3],
      ["acme/docs", 1],
    ]);
  });

  it("holds still only when every session that hot is set aside", () => {
    expect(only([working(1, "burn", { parked: true })])?.still).toBe(true);
    expect(only([working(1, "burn", { parked: true }), working(2, "burn")])?.still).toBe(false);
    expect(only([working(1, "burn", { parked: true }), working(2, "cook")])?.still).toBe(true);
  });
});

describe("stoveOf — the session a click enlarges", () => {
  it.each<[string, StoveRow[], number]>([
    ["the one waiting, over a hotter one", [working(1, "burn"), row(2, { status: "blocked" })], 2],
    ["the hottest", [working(1, "cook"), working(2, "burn"), row(3, { status: "done" })], 2],
    ["the finished one, when nothing is lit", [row(1), row(2, { status: "done" })], 2],
    ["the first, when all are idle", [row(1), row(2)], 1],
  ])("is %s", (_name, rows, uid) => {
    expect(only(rows)?.uid).toBe(uid);
  });

  it("walks through every session that hot, a shell that only its CPU lights too", () => {
    const rows = [working(1, "burn"), row(2, { burner: lit("burn", 0) }), working(3, "cook")];
    expect([null, 1, 2].map((expanded) => only(rows, expanded)?.uid)).toEqual([1, 2, 1]);
  });

  it("is the next of those that are equal once one of them is enlarged, and starts over after the last", () => {
    const rows = [row(1, { status: "blocked" }), working(2, "burn"), row(3, { status: "blocked" })];
    expect([null, 1, 3, 2].map((expanded) => only(rows, expanded)?.uid)).toEqual([1, 3, 1, 1]);
  });
});

describe("stoveOf — the names", () => {
  const labels = (...names: string[]) =>
    stoveOf(
      names.map((name, uid) => row(uid, { project: { key: name.toLowerCase(), name } })),
      null,
    ).map(({ label }) => label);

  it("is the last part, and the whole name only where two projects share it", () => {
    expect(labels("acme/app", "/Users/me/notes")).toEqual(["app", "notes"]);
    expect(labels("acme/app", "other/app", "acme/docs")).toEqual(["acme/app", "other/app", "docs"]);
    expect(labels("C:\\work\\tool", "/")).toEqual(["tool", "/"]);
  });
});

it("shows the stove from the second project on", () => {
  expect([[], [row(1), row(2)], [row(1), row(2, { project: DOCS })]].map((rows) => showsStove(stoveOf(rows, null)))).toEqual([false, false, true]);
});
