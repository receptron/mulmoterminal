// A launch the panel is still making a worktree or checking a directory for, while the user goes to another terminal (#4290).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, watch } from "vue";
import { router } from "../../../src/router";
import { onScreenNow, type OnScreen } from "../../../src/composables/onScreen";
import { enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { restoreCell } from "../../../src/composables/useNewTerminal";
import { MAX_TERMINALS } from "../../../src/components/gridTabs";
import { officeGrid } from "../../../src/composables/officeChats";
import GridView from "../../../src/components/GridView.vue";

vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  return { usePubSub: () => ({ subscribe: nothing, onReconnect: nothing, onConnect: nothing }) };
});

/** Whether a terminal may take the keyboard, for each cell as it came on screen. */
const mayType = new Map<number, boolean>();

type Shown = { uid: number; session: string | null; cwd: string | null; autoStart?: boolean };
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array<Shown>, required: true }, expandedUid: { type: Number, default: null } },
  emits: ["toggle-expand"],
  setup: (props, { expose }) => {
    expose({ openCanvasFor: () => undefined });
    watch(
      () => props.cells,
      (all) => all.filter(({ uid }) => !mayType.has(uid)).forEach(({ uid }) => mayType.set(uid, enlargedMayTakeFocus(uid))),
      { flush: "post" },
    );
    return () => h("div");
  },
});
const Toolbar = defineComponent({ name: "AppToolbar", emits: ["add-terminal"], setup: () => () => h("div") });
const Panel = defineComponent({ name: "LaunchPanel", emits: ["start", "resume"], setup: () => () => h("div") });

const WORKTREE = "/w-worktree";
const RESUMED = "33333333-3333-4333-8333-333333333333";
const sessionOf = (n: number): string => `000000${String(n).padStart(2, "0")}-0000-4000-8000-000000000000`;
let wrapper: VueWrapper;

const mountGrid = async (count: number, expanded: number | null, more: object[] = []): Promise<void> => {
  const own = Array.from({ length: count }, (_, uid) => ({ session: sessionOf(uid), cwd: "/w" }));
  const cells = [...own, ...more].map((cell, uid) => ({ uid, id: `00000000-0000-4000-8000-${String(uid).padStart(12, "0")}`, ...cell }));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded, page: 0, sortMode: "manual" }));
  await router.push("/terminals");
  wrapper = mount(GridView, {
    global: { stubs: { TerminalGrid: Grid, AppToolbar: Toolbar, LaunchPanel: Panel, SettingsModal: true, OfficeDocumentTabs: true } },
  });
  await flushPromises();
  wrapper.findComponent(Toolbar).vm.$emit("add-terminal");
  await flushPromises();
};
const grid = () => wrapper.findComponent(Grid);
const cells = (): Shown[] => grid().props("cells");
const enlarged = (): number | null => grid().props("expandedUid");
const panel = () => wrapper.findComponent(Panel);
const toggle = async (uid: number): Promise<void> => {
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  grid().vm.$emit("toggle-expand", uid);
  await flushPromises();
};

const start = { event: "start", value: { dir: WORKTREE, pick: "claude", choice: null, account: null }, made: { cwd: WORKTREE, autoStart: true } };
const resume = { event: "resume", value: { id: RESUMED, cwd: WORKTREE, agent: "claude" }, made: { cwd: WORKTREE, session: RESUMED } };
const launch = async ({ event, value }: { event: string; value: object }, asked?: OnScreen): Promise<void> => {
  panel().vm.$emit(event, value, asked);
  await flushPromises();
};

beforeEach(() => {
  localStorage.clear();
  mayType.clear();
  const answer = { cwd: "/w", home: "/w", cwdPresets: [], launchers: [], sessions: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(answer))),
  );
});
afterEach(() => {
  wrapper.unmount();
  vi.unstubAllGlobals();
});

it.each([start, resume])("$event: leaves the terminal enlarged meanwhile, and starts behind it", async (asking) => {
  await mountGrid(2, 0);
  const asked = onScreenNow();
  await toggle(1);
  await launch(asking, asked);
  expect(enlarged()).toBe(1);
  expect(cells().at(-1)).toMatchObject(asking.made);
  expect(mayType.get(cells().at(-1)?.uid ?? -1)).toBe(false);
  expect(panel().exists()).toBe(false);
});

it.each([start, resume])("$event: is shown when the user stayed, or nothing was waited for", async (asking) => {
  await mountGrid(2, 0);
  const asked = onScreenNow();
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  await launch(asking, asked);
  const first = cells().find((cell) => cell.uid === enlarged());
  expect(first).toMatchObject(asking.made);
  wrapper.findComponent(Toolbar).vm.$emit("add-terminal");
  await flushPromises();
  await launch(start);
  expect(cells().find((cell) => cell.uid === enlarged())).toMatchObject(start.made);
  expect(enlarged()).not.toBe(first?.uid);
});

// A cell on a page not shown is not mounted, and what was asked for would never start.
it("turns the page of the tiles to it all the same", async () => {
  await mountGrid(9, 0);
  const asked = onScreenNow();
  await toggle(0);
  expect(enlarged()).toBeNull();
  await launch(start, asked);
  expect(cells()).toMatchObject([start.made]);
});

// The empty launch cell of a grid that had nothing else.
it.each([
  { which: "another terminal is", chosen: 1, left: false },
  { which: "it is itself", chosen: 0, left: true },
])("drops the empty launch cell unless it is the one enlarged: $which", async ({ chosen, left }) => {
  await mountGrid(0, null);
  [0, 1].forEach((n) => restoreCell({ session: sessionOf(n), cwd: "/w" }));
  await flushPromises();
  const isEmpty = (cell: Shown): boolean => cell.session === null && !cell.autoStart;
  const uid = [cells().find(isEmpty)?.uid, cells().find((cell) => cell.session === sessionOf(1))?.uid][chosen] ?? -1;
  await toggle(cells().find((cell) => cell.session === sessionOf(0))?.uid ?? -1);
  const asked = onScreenNow();
  await toggle(uid);
  expect(enlarged()).toBe(uid);
  await launch(start, asked);
  expect(enlarged()).toBe(uid);
  expect(cells().some(isEmpty)).toBe(left);
  expect(cells().filter((cell) => cell.autoStart)).toHaveLength(1);
});

it("a session that has a cell goes on in that one, unshown", async () => {
  await mountGrid(2, 0, [{ session: RESUMED, cwd: "/w" }]);
  const asked = onScreenNow();
  await toggle(1);
  await launch(resume, asked);
  expect(enlarged()).toBe(1);
  const [cell, ...more] = cells().filter(({ session }) => session === RESUMED);
  expect(more).toEqual([]);
  expect(cell).toMatchObject({ cwd: WORKTREE });
  expect(cell?.uid).not.toBe(2);
  expect(panel().exists()).toBe(false);
});

it("leaves the page the tiles go back to", async () => {
  await mountGrid(9, 0);
  const asked = onScreenNow();
  await toggle(1);
  await launch(start, asked);
  expect(cells()).toHaveLength(10);
  // Read before the way back, which works the page out again.
  expect(officeGrid()?.state.value.page).toBe(0);
  await toggle(1);
  expect(cells()).toHaveLength(9);
});

it("stays open over a grid that has filled up", async () => {
  await mountGrid(MAX_TERMINALS - 1, 0);
  const asked = onScreenNow();
  await toggle(1);
  restoreCell({ session: RESUMED, cwd: "/w" });
  await flushPromises();
  await toggle(1);
  await launch(start, asked);
  expect(cells()).toHaveLength(MAX_TERMINALS);
  expect(panel().exists()).toBe(true);
});
