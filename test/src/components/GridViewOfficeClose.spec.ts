// The office shows one conversation. Closed, the grid used to enlarge the cell beside it, whatever terminal that was (#4219).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref, watch, type PropType } from "vue";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { router } from "../../../src/router";
import { STATE_KEY, type Cell } from "../../../src/components/gridTabs";
import { enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

const WORKSPACE = "/w";
const uuid = (n: number, digit: string): string =>
  `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${String(n).padStart(12, "0")}`;
const cellOf = (uid: number, cwd: string): Cell => ({ uid, id: uuid(uid, "c"), session: uuid(uid, "a"), cwd });

// A cell takes the keyboard as it becomes the enlarged one, unless told not to: what Terminal.vue does.
const Tile = defineComponent({
  props: { uid: { type: Number, required: true }, enlarged: { type: Boolean, required: true } },
  setup(props) {
    const input = ref<HTMLElement | null>(null);
    watch(
      () => props.enlarged,
      (enlarged) => enlarged && enlargedMayTakeFocus(props.uid) && input.value?.focus(),
    );
    return () => h("div", { "data-uid": props.uid }, [h("textarea", { ref: input, "data-terminal": props.uid })]);
  },
});
const GridStub = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array as PropType<Cell[]>, required: true }, expandedUid: { type: Number as PropType<number | null>, default: null } },
  emits: ["close"],
  setup: (props) => () =>
    h(
      "div",
      props.cells.map(({ uid }) => h(Tile, { key: uid, uid, enlarged: uid === props.expandedUid })),
    ),
});

const GridView = (await import("../../../src/components/GridView.vue")).default;

let mounted: VueWrapper | null = null;
let elsewhere: HTMLInputElement;

/** The grid at `path`, over these cells. */
async function gridAt(path: string, cells: Cell[], expanded: number | null = null) {
  localStorage.setItem(STATE_KEY, JSON.stringify({ cells, expanded, page: 0, nextUid: cells.length, sortMode: "manual" }));
  await router.push(path);
  mounted = mount(GridView, {
    attachTo: document.body,
    global: { stubs: { TerminalGrid: GridStub, AppToolbar: true, SettingsModal: true, OfficeDocumentTabs: true, RouterLink: true } },
  });
  await flushPromises();
  const grid = mounted.findComponent(GridStub);
  const enlargedCell = (): Cell | undefined => grid.props("cells").find(({ uid }) => uid === grid.props("expandedUid"));
  const closeEnlarged = async (): Promise<void> => {
    grid.vm.$emit("close", enlargedCell()?.uid);
    await flushPromises();
  };
  return { enlargedCell, closeEnlarged };
}
const focusedTerminal = (): string | null => document.activeElement?.getAttribute("data-terminal") ?? null;

beforeEach(() => {
  localStorage.clear();
  elsewhere = document.body.appendChild(document.createElement("input"));
  globalThis.fetch = vi.fn(
    async () => new Response(JSON.stringify({ cwd: WORKSPACE, home: "/home", cwdPresets: [], launchers: [], sessions: [] }), { status: 200 }),
  );
});
afterEach(async () => {
  mounted?.unmount();
  mounted = null;
  elsewhere.remove();
  await router.push("/terminals");
});

describe("a conversation closed in the office", () => {
  const chats = () => [cellOf(0, WORKSPACE), cellOf(1, "/repo"), cellOf(2, WORKSPACE)];

  it("gives its place to another conversation, which takes the keyboard it had", async () => {
    const { enlargedCell, closeEnlarged } = await gridAt("/office", chats());
    expect(enlargedCell()?.session).toBe(uuid(0, "a"));
    document.querySelector<HTMLElement>('[data-terminal="0"]')?.focus();
    await closeEnlarged();
    expect(enlargedCell()?.session).toBe(uuid(2, "a"));
    expect(focusedTerminal()).toBe(String(enlargedCell()?.uid));
  });

  it("does not take the keyboard from where the user is typing", async () => {
    const { enlargedCell, closeEnlarged } = await gridAt("/office", chats());
    elsewhere.focus();
    await closeEnlarged();
    expect(enlargedCell()?.session).toBe(uuid(2, "a"));
    expect(document.activeElement).toBe(elsewhere);
  });

  it("never gives it to another terminal: with none left, a new conversation is started", async () => {
    const { enlargedCell, closeEnlarged } = await gridAt("/office", [cellOf(0, WORKSPACE), cellOf(1, "/repo")]);
    await closeEnlarged();
    expect(enlargedCell()).toMatchObject({ cwd: WORKSPACE, session: null, autoStart: true });
  });

  it("on the terminals, still gives it to the cell beside it", async () => {
    const { enlargedCell, closeEnlarged } = await gridAt("/terminals", chats(), 0);
    await closeEnlarged();
    expect(enlargedCell()?.session).toBe(uuid(1, "a"));
  });
});
