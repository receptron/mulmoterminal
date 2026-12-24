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
  emits: ["toggle-expand", "focus-cell", "close"],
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

const act = (type: string): boolean => (document.activeElement ?? document.body).dispatchEvent(new Event(type, { bubbles: true }));
/** The browser is done with what the user did: what takes the keyboard after this does so by itself. */
const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve));
  await flushPromises();
};
/** The first half of a press: the keyboard moves at once, and leaves whatever had it when `target` takes none. */
const pressDown = (target: HTMLElement | null): void => {
  press();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  target?.focus();
};
const pressOn = async (target: HTMLElement | null): Promise<void> => {
  pressDown(target);
  await settle();
  act("pointerup");
};
const added: Element[] = [];
const add = (html: string): HTMLElement => {
  const holder = document.body.appendChild(document.createElement("div"));
  added.push(holder);
  holder.innerHTML = html;
  const control = holder.querySelector<HTMLElement>("[data-control]");
  if (!control) throw new Error("no control in the markup");
  return control;
};
afterEach(() => added.splice(0).forEach((holder) => holder.remove()));

describe("another tile of the same page, gone to while a chat is starting", () => {
  /** A control of the tile `uid`, which tells the grid as the real one does. */
  const inTile = (uid: number, control: string): HTMLElement => {
    const element = add(`<div data-uid="${uid}">${control}</div>`);
    element.addEventListener("focus", () => grid().vm.$emit("focus-cell", uid));
    return element;
  };
  const terminalIn = (uid: number) => inTile(uid, '<textarea data-control class="xterm-helper-textarea"></textarea>');
  const onTiles = async () => {
    storeGrid(null);
    await show("/terminals");
    const first = terminalIn(0);
    await pressOn(first);
    return { first, finish: await start(openHelpChat) };
  };

  it.each([
    ["its terminal", '<textarea data-control class="xterm-helper-textarea"></textarea>'],
    ["its chat", "<textarea data-control></textarea>"],
  ])("keeps the keyboard, also once pressed beside: %s", async (_what, control) => {
    const { finish } = await onTiles();
    await pressOn(inTile(1, control));
    await pressOn(null);
    await finish();
    expect(cells().map((cell) => cell.session)).toEqual([FIRST, CHOSEN, STARTED_FIRST]);
    expect(mayType.get(STARTED_FIRST)).toBe(false);
  });

  it("keeps it while the press is still held, as for selecting output", async () => {
    const { finish } = await onTiles();
    pressDown(terminalIn(1));
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(false);
  });

  it("keeps it once typed in, though it took it by itself", async () => {
    const { finish } = await onTiles();
    await pressOn(null);
    terminalIn(1).focus();
    act("keydown");
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(false);
  });

  it("keeps it when gone to with a key", async () => {
    const { finish } = await onTiles();
    act("keydown");
    terminalIn(1).focus();
    await settle();
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(false);
  });

  it("keeps it when the terminal takes it at the mouse button, long after the finger or pen came down", async () => {
    const { finish } = await onTiles();
    press();
    await settle();
    act("mousedown");
    terminalIn(1).focus();
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(false);
  });

  it("does not hold it back for another tile typed in before the chat was asked for", async () => {
    storeGrid(null);
    await show("/terminals");
    await pressOn(terminalIn(1));
    await pressOn(inTile(0, "<button data-control></button>"));
    const finish = await start(openHelpChat);
    await pressOn(null);
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(true);
  });

  it("does not hold it back from the chat for the tile typed in before, for no tile, or for a button of another", async () => {
    const { first, finish } = await onTiles();
    await pressOn(first);
    await pressOn(null);
    await pressOn(inTile(1, "<button data-control></button>"));
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(true);
  });

  it("does not hold it back once that tile is closed", async () => {
    const { finish } = await onTiles();
    await pressOn(terminalIn(1));
    grid().vm.$emit("close", 1);
    await settle();
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(true);
  });

  it("does not hold it back for a terminal that took it by itself, a press being held or not", async () => {
    const { finish } = await onTiles();
    pressDown(null);
    await settle();
    terminalIn(1).focus();
    act("pointerup");
    await settle();
    await finish();
    expect(mayType.get(STARTED_FIRST)).toBe(true);
  });
});

describe("a text field of the screen a chat was asked for on", () => {
  const TEXT = "a reply";
  const onBoard = async () => {
    await show("/terminals");
    await router.push("/github/board");
    return start(openHelpChat);
  };
  const type = (field: HTMLElement, text: string): void => {
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) field.value = text;
    act("input");
  };

  it.each([
    ["an input", "<input data-control>"],
    ...["text", "search", "url", "email", "tel", "password", "number"].map((kind) => [`an input for ${kind}`, `<input data-control type="${kind}">`]),
    ["a textarea", "<textarea data-control></textarea>"],
    ["the chat in a collection's pane", '<div data-uid="1"><textarea data-control></textarea></div>'],
    ["editable text", '<div data-control contenteditable="true" tabindex="0"></div>'],
  ])("keeps the screen while the user is in it: %s", async (_what, html) => {
    const finish = await onBoard();
    await pressOn(add(html));
    await finish();
    expect(place()).toBe("githubBoard");
    expect(onScreen()).toBe(FIRST);
    expect(cells().map((cell) => cell.session)).toContain(STARTED_FIRST);
  });

  it.each([
    ["a button", "<button data-control></button>"],
    ["a checkbox", '<input data-control type="checkbox">'],
    ["a radio button", '<input data-control type="radio">'],
    ["a slider", '<input data-control type="range" value="5">'],
    ["a colour", '<input data-control type="color" value="#112233">'],
    ["text that is not editable", '<div data-control contenteditable="false" tabindex="0"></div>'],
    ["a terminal in a collection's pane", '<div data-uid="1"><textarea data-control class="xterm-helper-textarea"></textarea></div>'],
  ])("is not what this is: %s", async (_what, html) => {
    const finish = await onBoard();
    await pressOn(add(html));
    await finish();
    expect(onScreen()).toBe(STARTED_FIRST);
  });

  it.each([
    { left: "with text in it", text: TEXT, then: "githubBoard" },
    { left: "empty, or sent", text: "", then: "terminals" },
  ])("keeps the screen after the user left it only $left", async ({ text, then }) => {
    const finish = await onBoard();
    const field = add('<input data-control type="text">');
    await pressOn(field);
    type(field, TEXT);
    type(field, text);
    await pressOn(add("<button data-control></button>"));
    await finish();
    expect(place()).toBe(then);
  });

  it("does not keep the screen for a reply left before the chat was asked for", async () => {
    await show("/terminals");
    await router.push("/github/board");
    const field = add("<textarea data-control></textarea>");
    await pressOn(field);
    type(field, TEXT);
    await pressOn(add("<button data-control></button>"));
    const finish = await start(openHelpChat);
    await pressOn(null);
    await finish();
    expect(onScreen()).toBe(STARTED_FIRST);
  });

  it("keeps the screen for a reply left in one field, whatever is gone to next", async () => {
    const finish = await onBoard();
    const field = add("<textarea data-control></textarea>");
    await pressOn(field);
    type(field, TEXT);
    const next = add("<textarea data-control></textarea>");
    await pressOn(next);
    type(next, TEXT);
    next.remove();
    await pressOn(add("<textarea data-control></textarea>"));
    await pressOn(null);
    await finish();
    expect(place()).toBe("githubBoard");
  });

  it("keeps the screen for text put in a field that was not gone to, as by dictation", async () => {
    const finish = await onBoard();
    await pressOn(null);
    const field = add("<textarea data-control></textarea>");
    field.focus();
    type(field, TEXT);
    field.blur();
    await finish();
    expect(place()).toBe("githubBoard");
  });

  it("keeps the screen for a field an assistive click goes to", async () => {
    const finish = await onBoard();
    await pressOn(null);
    act("click");
    add("<textarea data-control></textarea>").focus();
    await finish();
    expect(place()).toBe("githubBoard");
  });

  it("does not keep the screen for a field that only took the keyboard by itself, or that came filled in", async () => {
    const finish = await onBoard();
    await pressOn(null);
    add("<textarea data-control></textarea>").focus();
    await pressOn(add('<input data-control value="filled in">'));
    await pressOn(null);
    await finish();
    expect(onScreen()).toBe(STARTED_FIRST);
  });

  it("does not keep the screen when it is the one they asked from, or is gone", async () => {
    await show("/terminals");
    await router.push("/github/board");
    const from = add("<input data-control>");
    await pressOn(from);
    const finish = await start(openHelpChat);
    await pressOn(from);
    await finish();
    expect(place()).toBe("terminals");
    await router.push("/github/board");
    const finishSecond = await start(openHelpChat);
    const field = add("<textarea data-control></textarea>");
    await pressOn(field);
    type(field, TEXT);
    field.remove();
    await finishSecond(STARTED_SECOND);
    expect(onScreen()).toBe(STARTED_SECOND);
  });
});
