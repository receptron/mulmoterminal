// The cell's rendering of "set aside" (#992). Its own file rather than more lines in
// TerminalCell.spec.ts, which already trips the max-lines warning.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import TerminalCell from "../../../src/components/TerminalCell.vue";
import { SUNK_CELL } from "../../../src/components/cellParked";
import { connView } from "../../../src/composables/useTerminalConnections";
import { initialConnView } from "../../../src/composables/connViewFrames";
import { ENMA_FACE, ENMA_SESSION, PLAIN_SESSION } from "./enmaSessions";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

vi.mock("../../../src/components/Terminal.vue", () => ({
  default: { name: "TerminalView", props: ["sessionId", "connectKey", "cwd", "hideHeader"], template: '<div class="stub-term" />' },
}));

const SESSION = "44444444-4444-4444-4444-444444444444";
const SWAY = "animate-burner-flame";

interface Activity {
  background?: number;
  working?: boolean;
  waiting?: boolean;
  event?: string;
}

const seed = (activity: Activity) => {
  globalThis.fetch = vi.fn(async () => ({
    ok: true,
    json: async () => ({ working: false, waiting: false, lastPrompt: null, ...activity }),
  })) as unknown as typeof fetch;
};

function mountCell(props: { parked?: boolean; expanded?: boolean; zoomed?: boolean; initialSessionId?: string } = {}) {
  return mount(TerminalCell, {
    props: {
      uid: 1,
      cellId: "1",
      expanded: false,
      zoomed: false,
      initialSessionId: SESSION,
      initialCwd: null,
      defaultCwd: "/home/me/my-project",
      presets: [],
      home: "/home/me",
      cancellable: false,
      openSessionIds: [],
      openCwds: [],
      ...props,
    },
  });
}

const innerClasses = (w: ReturnType<typeof mount>) => w.find(".cell-inner").classes();
const burner = (w: ReturnType<typeof mount>) => w.get('[data-testid="cockpit-burner"]');
const makeHot = () => connView.set("cell-1", { ...initialConnView(null), status: "connected", heatLevel: 4 });

beforeEach(() => seed({}));

afterEach(() => connView.clear());

describe("TerminalCell parking", () => {
  it("leaves an unparked cell at full strength", async () => {
    const w = mountCell();
    await flushPromises();
    expect(innerClasses(w)).not.toContain(SUNK_CELL);
  });

  it("sinks a parked cell", async () => {
    const w = mountCell({ parked: true });
    await flushPromises();
    expect(innerClasses(w)).toContain(SUNK_CELL);
  });

  it("brings it back when unparked", async () => {
    const w = mountCell({ parked: true });
    await flushPromises();
    await w.setProps({ parked: false });
    expect(innerClasses(w)).not.toContain(SUNK_CELL);
  });

  it.each([
    ["tiled", {}],
    ["enlarged", { expanded: true }],
    ["thumbnail", { zoomed: true }],
  ])("draws Enma by the cell's session: %s", async (_name, props) => {
    seed({ working: true });
    makeHot();
    const faceOf = async (initialSessionId: string) => {
      const w = mountCell({ ...props, initialSessionId });
      await flushPromises();
      return burner(w).find(ENMA_FACE).exists();
    };
    expect([await faceOf(ENMA_SESSION), await faceOf(PLAIN_SESSION)]).toEqual([true, false]);
  });

  it.each([
    ["tiled", {}],
    ["enlarged", { expanded: true }],
    ["thumbnail", { zoomed: true }],
  ])("follows a connection that comes and changes after it was mounted: %s", async (_name, props) => {
    seed({ working: true });
    const w = mountCell(props);
    await flushPromises();
    expect(burner(w).attributes("data-level")).toBe("cook");
    connView.set("cell-1", { ...initialConnView(null), status: "connected", activeAgents: 5 });
    await flushPromises();
    expect(burner(w).attributes("data-level")).toBe("burn");
    expect(w.get('[data-testid="cockpit-agents"]').text()).toBe("5");
    const view = connView.get("cell-1");
    if (view) view.activeAgents = 2;
    await flushPromises();
    expect(burner(w).attributes("data-level")).toBe("cook");
    expect(w.get('[data-testid="cockpit-agents"]').text()).toBe("2");
  });

  it("shows background work alone as a low flame, and says so in the thumbnail's badge", async () => {
    seed({ working: false, background: 1 });
    for (const zoomed of [false, true]) {
      const w = mountCell({ zoomed });
      await flushPromises();
      expect(burner(w).attributes("data-level")).toBe("simmer");
      if (zoomed) expect(w.get('[data-testid="cockpit-badge"]').text()).toBe("background");
    }
  });

  // Motion at the edge of vision is what parking is meant to stop paying for, so a strong flame has
  // to hold still. The flame stays; only the movement goes.
  it("holds a strong flame still, in the header and in the thumbnail", async () => {
    seed({ working: true });
    makeHot();
    for (const zoomed of [false, true]) {
      const w = mountCell({ parked: true, zoomed });
      await flushPromises();
      expect(burner(w).attributes("data-level")).toBe("burn");
      expect(burner(w).html()).not.toContain(SWAY);
    }
  });

  it("lets it sway when the same session is not parked", async () => {
    seed({ working: true });
    makeHot();
    for (const zoomed of [false, true]) {
      const w = mountCell({ zoomed });
      await flushPromises();
      expect(burner(w).html()).toContain(SWAY);
    }
  });

  // The accident this feature could cause: a session stopped for a permission prompt, hidden
  // because it was set aside. Nothing proceeds there until the user answers.
  it("never sinks a cell that is waiting on the user", async () => {
    seed({ waiting: true, event: "Notification" });
    const w = mountCell({ parked: true });
    await flushPromises();
    expect(innerClasses(w)).not.toContain(SUNK_CELL);
  });

  // A finished turn is the expected outcome of parking a running agent, so it stays sunk —
  // unlike `blocked` above.
  it("stays sunk when the parked agent finishes its turn", async () => {
    seed({ waiting: true, event: "Stop" });
    const w = mountCell({ parked: true });
    await flushPromises();
    expect(innerClasses(w)).toContain(SUNK_CELL);
  });

  // Enlarging a parked cell is how you look at one WITHOUT waking it. Coming back to full
  // strength on selection would un-park it by the very act of checking on it.
  it("stays sunk while it is the enlarged cell", async () => {
    const w = mountCell({ parked: true, expanded: true });
    await flushPromises();
    expect(innerClasses(w)).toContain(SUNK_CELL);
  });

  // The claim the whole design rests on: a tile and a filmstrip thumbnail are the SAME component
  // instance, teleported rather than remounted (docs/grid-view-modes.md), so one rule covers both.
  // Every other case here mounts the tiled path, which left that claim asserted only in prose.
  // `zoomed && !expanded` is what puts a cell in the strip.
  it("sinks a thumbnail in the filmstrip, not just a tile", async () => {
    const w = mountCell({ parked: true, zoomed: true });
    await flushPromises();
    expect(w.find(".cell-header").exists()).toBe(true); // the strip's CockpitHeader variant
    expect(innerClasses(w)).toContain(SUNK_CELL);
  });

  // What DOES wake it: putting something in. The terminal reports real input only — keystrokes,
  // bound keys and pastes — never the output the server writes back.
  it("wakes on the terminal's first input", async () => {
    const w = mountCell({ parked: true });
    await flushPromises();
    w.findComponent({ name: "TerminalView" }).vm.$emit("input");
    expect(w.emitted("park")?.[0]).toEqual([false]);
  });

  it("says nothing when an awake cell is typed into", async () => {
    const w = mountCell();
    await flushPromises();
    w.findComponent({ name: "TerminalView" }).vm.$emit("input");
    expect(w.emitted("park")).toBeUndefined();
  });

  it("asks the grid to park, and to wake once parked", async () => {
    const w = mountCell();
    await flushPromises();
    await w.find('[data-testid="cell-park-btn"]').trigger("click");
    expect(w.emitted("park")?.[0]).toEqual([true]);

    await w.setProps({ parked: true });
    await w.find('[data-testid="cell-park-btn"]').trigger("click");
    expect(w.emitted("park")?.[1]).toEqual([false]);
  });
});
