// The stove above the cockpit roster (#4387), mounted in the grid that feeds it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { mount } from "@vue/test-utils";
import TerminalGrid from "../../../src/components/TerminalGrid.vue";
import type { CockpitRow } from "../../../src/components/TerminalGrid.vue";
import { initialConnView } from "../../../src/composables/connViewFrames";
import { setCockpitStove } from "../../../src/composables/cockpitStove";
import { connView } from "../../../src/composables/useTerminalConnections";
import { ENMA_FACE, ENMA_SESSION, PLAIN_SESSION } from "./enmaSessions";
import { rosterRow } from "./rosterRow";

vi.mock("../../../src/components/TerminalCell.vue", () => ({ default: { name: "TerminalCell", template: "<div />" } }));

const APP = { key: "acme/app", name: "Acme/App" };
const DOCS = { key: "acme/docs", name: "Acme/docs" };
const mountRoster = (listRows: CockpitRow[], expandedUid = 0, sessionOf = (uid: number) => `s${uid}`) =>
  mount(TerminalGrid, {
    props: {
      cells: listRows.map(({ uid }) => ({ uid, id: `test-cell-${uid}`, session: sessionOf(uid), cwd: "/work" })),
      expandedUid,
      listRows,
      defaultCwd: "/work",
      presets: [],
      launchers: [],
      home: "/work",
      openSessionIds: [],
      openCwds: [],
      reorderable: false,
      listMode: true,
    },
  });
const TWO = [
  rosterRow(0, { project: APP, status: "working" }),
  rosterRow(1, { project: DOCS, status: "blocked" }),
  rosterRow(2, { project: APP, status: "working" }),
];
const burners = (w: ReturnType<typeof mountRoster>) => w.findAll('[data-testid="stove-burner"]');

beforeEach(() => {
  [0, 1, 2].forEach((uid) => connView.set(`cell-test-cell-${uid}`, { ...initialConnView(null), status: "connected", activeAgents: uid === 2 ? 9 : 1 }));
});
afterEach(() => {
  connView.clear();
  setCockpitStove(true);
  localStorage.clear();
});

describe("the stove above the roster", () => {
  it("lights one burner per project, and outlines and names the one that needs the user", async () => {
    const w = mountRoster(TWO);
    await nextTick();
    const [app, docs] = burners(w);
    expect(burners(w).map((burner) => burner.text())).toEqual(["App2", "docs"]);
    expect(app?.get('[data-testid="cockpit-burner"]').attributes("data-level")).toBe("burn");
    expect(app?.attributes("aria-label")).toMatch(/^Acme\/App, Burning.*, 2 sessions$/);
    expect(app?.attributes("data-needs-you")).toBe("false");
    expect(docs?.find('[data-testid="cockpit-rail-dot"]').exists()).toBe(true);
    expect(app?.get('[data-testid="stove-sessions"]').text()).toBe("2");
    expect(docs?.find('[data-testid="stove-sessions"]').exists()).toBe(false);
    expect(docs?.attributes("data-tip")).toBe("Acme/docs\nwaiting for you");
    expect(docs?.classes()).toContain("border-[#f59e0b]");
    expect(app?.classes()).not.toContain("border-[#f59e0b]");
    w.unmount();
  });

  it("enlarges the session a burner stands for", async () => {
    const w = mountRoster(TWO);
    await nextTick();
    await burners(w)[0]?.trigger("click");
    await burners(w)[1]?.trigger("click");
    expect(w.emitted("toggle-expand")).toEqual([[2], [1]]);
    w.unmount();
  });

  it.each([
    [ENMA_SESSION, PLAIN_SESSION, true],
    [PLAIN_SESSION, ENMA_SESSION, false],
  ])("has Enma when its hottest session does, not a cooler one", async (hottest, cooler, there) => {
    const w = mountRoster(TWO, 0, (uid) => (uid === 2 ? hottest : cooler));
    await nextTick();
    expect(burners(w)[0]?.find(ENMA_FACE).exists()).toBe(there);
    w.unmount();
  });

  it("follows a row as its session starts and stops working", async () => {
    const w = mountRoster(TWO);
    await w.setProps({ listRows: [rosterRow(0, { project: APP }), rosterRow(1, { project: DOCS, status: "working" })] });
    const [app, docs] = burners(w);
    expect(app?.find('[data-testid="cockpit-burner"]').exists()).toBe(false);
    expect(docs?.get('[data-testid="cockpit-burner"]').attributes("data-level")).toBe("cook");
    expect(docs?.attributes("data-needs-you")).toBe("false");
    w.unmount();
  });

  // The browser's own work, so only what asks for it can be held here.
  it("stays in view over the rows, and scrolls in itself rather than cover them", async () => {
    const w = mountRoster(TWO);
    await nextTick();
    expect(w.get('[data-testid="roster-stove"]').classes()).toEqual(expect.arrayContaining(["sticky", "-top-1.5", "-mt-1.5", "-ml-1.5", "shrink-0"]));
    // What the negative offsets cancel: a different padding here opens the gap again.
    expect(w.get('[data-testid="cockpit"]').classes()).toEqual(expect.arrayContaining(["py-1.5", "pl-1.5", "pr-0"]));
    expect(w.get('[data-testid="stove-burners"]').classes()).toEqual(expect.arrayContaining(["max-h-28", "overflow-y-auto"]));
    w.unmount();
  });

  it("folds to its heading, which still counts who is waiting, and is remembered", async () => {
    const w = mountRoster(TWO);
    await nextTick();
    const heading = w.get('[data-testid="stove-fold"]');
    expect(heading.attributes("aria-expanded")).toBe("true");
    await heading.trigger("click");
    expect(burners(w)).toHaveLength(0);
    expect(heading.attributes("aria-expanded")).toBe("false");
    expect(w.get('[data-testid="stove-waiting"]').text()).toBe("1 waiting for you");
    w.unmount();

    const again = mountRoster(TWO);
    await nextTick();
    expect(burners(again)).toHaveLength(0);
    await again.get('[data-testid="stove-fold"]').trigger("click");
    expect(burners(again)).toHaveLength(2);
    again.unmount();

    const opened = mountRoster([rosterRow(0, { project: APP }), rosterRow(1, { project: DOCS })]);
    await nextTick();
    expect(burners(opened)).toHaveLength(2);
    expect(opened.find('[data-testid="stove-waiting"]').exists()).toBe(false);
    opened.unmount();
  });

  // Three projects, two of them waiting, in four sessions: no two of the numbers it could show are equal.
  it("counts the projects, and those waiting, open and folded alike", async () => {
    const blocked = (uid: number, project: typeof APP) => rosterRow(uid, { project, status: "blocked" });
    const w = mountRoster([
      blocked(0, APP),
      blocked(1, DOCS),
      blocked(2, DOCS),
      blocked(3, DOCS),
      rosterRow(4, { project: { key: "acme/site", name: "Acme/site" } }),
    ]);
    await nextTick();
    const counts = () => [w.get('[data-testid="stove-total"]').text(), w.get('[data-testid="stove-waiting"]').text()];
    expect(counts()).toEqual(["3", "2 waiting for you"]);
    await w.get('[data-testid="stove-fold"]').trigger("click");
    expect(counts()).toEqual(["3", "2 waiting for you"]);
    w.unmount();
  });

  // `nearest` counts a row under the stove as in view, so the list is told how much of its top is covered.
  it("keeps the row the zoom moves to clear of itself", async () => {
    const STOVE_PX = 42;
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === "roster-stove" ? STOVE_PX : 0;
    });
    const w = mountRoster(TWO);
    await w.setProps({ expandedUid: 2 });
    await nextTick();
    expect(w.get<HTMLElement>('[data-testid="cockpit"]').element.style.getPropertyValue("scroll-padding-top")).toBe(`${STOVE_PX}px`);
    height.mockRestore();
    w.unmount();
  });

  it("is not there for one project, folded, or turned off", async () => {
    const shown = async (rows: CockpitRow[]) => {
      const w = mountRoster(rows);
      await nextTick();
      const there = w.find('[data-testid="roster-stove"]').exists();
      w.unmount();
      return there;
    };
    expect(await shown(TWO)).toBe(true);
    expect(await shown(TWO.filter((row) => row.project === APP))).toBe(false);
    setCockpitStove(false);
    expect(await shown(TWO)).toBe(false);
    setCockpitStove(true);
    localStorage.setItem("roster_collapsed", "1");
    expect(await shown(TWO)).toBe(false);
  });
});
