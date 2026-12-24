// @vitest-environment jsdom
// A chat still being started while the user types somewhere else: the real grid, launcher and router (#4282).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, watch } from "vue";
import { router } from "../../../src/router";
import { enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { openHelpChat } from "../../../src/components/helpChat";
import GridView from "../../../src/components/GridView.vue";

vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  return { usePubSub: () => ({ subscribe: nothing, onReconnect: nothing, onConnect: nothing }) };
});

const FIRST = "11111111-1111-4111-8111-111111111111";
const CHOSEN = "22222222-2222-4222-8222-222222222222";
const STARTED_FIRST = "88888888-8888-4888-8888-888888888888";
const STARTED_SECOND = "99999999-9999-4999-8999-999999999999";
let ready: ((session: string) => void)[];
let wrapper: VueWrapper;
/** The cells that came on screen, and whether a terminal in them may take the keyboard. */
const mayType = new Map<string, boolean>();

type Shown = { uid: number; id: string; session: string | null };
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array<Shown>, required: true }, expandedUid: { type: Number, default: null } },
  emits: ["toggle-expand", "focus-cell"],
  setup(props, { expose }) {
    expose({ openCanvasFor: () => undefined });
    const note = ({ uid, session }: Shown) => session && !mayType.has(session) && mayType.set(session, enlargedMayTakeFocus(uid));
    watch(
      () => props.cells,
      (cells) => cells.forEach(note),
      { flush: "post" },
    );
    return () => h("div");
  },
});

const answerFor = async (url: string): Promise<unknown> => {
  if (url.includes("spawnBackgroundChat")) return { jsonData: { chatId: await new Promise<string>((resolve) => ready.push(resolve)) } };
  if (url.includes("/api/config")) return { cwd: "/w", home: "/w", cwdPresets: [], launchers: [] };
  return { sessions: [] };
};
const storeGrid = (expanded: number | null): void => {
  const cells = [FIRST, CHOSEN].map((session, uid) => ({ uid, id: `00000000-0000-4000-8000-${String(uid).padStart(12, "0")}`, session, cwd: "/w" }));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded, page: 0, sortMode: "manual" }));
};
const show = async (path: string): Promise<void> => {
  await router.push(path);
  wrapper = mount(GridView, { global: { stubs: { TerminalGrid: Grid, AppToolbar: true, SettingsModal: true, OfficeDocumentTabs: true } } });
  await flushPromises();
};
const grid = () => wrapper.findComponent(Grid);
const cells = (): Shown[] => grid().props("cells");
const onScreen = (): string | null | undefined => cells().find((cell) => cell.uid === grid().props("expandedUid"))?.session;
const place = () => router.currentRoute.value.name;
const press = (): boolean => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
const start = async (ask: () => Promise<unknown>) => {
  const nth = ready.length;
  const started = ask();
  await flushPromises();
  expect(ready).toHaveLength(nth + 1);
  return async (session: string = STARTED_FIRST): Promise<void> => {
    ready[nth]?.(session);
    await started;
    await flushPromises();
  };
};

beforeEach(() => {
  localStorage.clear();
  ready = [];
  mayType.clear();
  storeGrid(0);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(await answerFor(String(input))))),
  );
});
afterEach(async () => {
  wrapper.unmount();
  vi.unstubAllGlobals();
  await router.push("/terminals");
});

describe("the keyboard, once the user types somewhere else while a chat is starting", () => {
  const typeIn = async (uid: number): Promise<void> => {
    press();
    grid().vm.$emit("focus-cell", uid);
    await flushPromises();
  };
  const onTiles = async () => {
    storeGrid(null);
    await show("/terminals");
    await typeIn(0);
    return start(openHelpChat);
  };
  const withField = async (tag: string, run: () => Promise<void>): Promise<void> => {
    const field = document.body.appendChild(document.createElement(tag));
    await run().finally(() => field.remove());
  };

  it("stays with another tile of the same page", async () => {
    const finish = await onTiles();
    await typeIn(1);
    await finish();
    expect(cells().map((cell) => cell.session)).toEqual([FIRST, CHOSEN, STARTED_FIRST]);
    expect(mayType.get(STARTED_FIRST)).toBe(false);
  });

  it.each([
    ["the tile they were in", () => typeIn(0)],
    ["no tile", async () => void press()],
  ])("goes to the chat when they press %s", async (_where, act) => {
    const finish = await onTiles();
    await act();
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(true);
  });

  it.each(["input", "textarea"])("stays with a text field of the screen they asked from: %s", async (tag) => {
    await show("/terminals");
    await router.push("/github/board");
    const finish = await start(openHelpChat);
    await withField(tag, async () => {
      press();
      document.querySelector<HTMLElement>(`body > ${tag}`)?.focus();
      await finish();
    });
    expect(place()).toBe("githubBoard");
    expect(onScreen()).toBe(FIRST);
    expect(cells().map((cell) => cell.session)).toContain(STARTED_FIRST);
  });

  it("does not hold the screen for the field they asked from, or for a button", async () => {
    await show("/terminals");
    await router.push("/github/board");
    await withField("input", async () => {
      document.querySelector<HTMLElement>("body > input")?.focus();
      const finish = await start(openHelpChat);
      press();
      await finish();
    });
    expect(place()).toBe("terminals");
    await router.push("/github/board");
    const finish = await start(openHelpChat);
    await withField("button", async () => {
      press();
      document.querySelector<HTMLElement>("body > button")?.focus();
      await finish(STARTED_SECOND);
    });
    expect(onScreen()).toBe(STARTED_SECOND);
  });
});
