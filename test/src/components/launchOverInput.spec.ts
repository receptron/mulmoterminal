// A terminal launched by hand over a screen something was entered in (#4325).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { computed, defineComponent, h } from "vue";
import { router } from "../../../src/router";
import { onScreenNow, type OnScreen } from "../../../src/composables/onScreen";
import { dropLaunchedBehind, launchedBehind } from "../../../src/composables/launchedBehind";
import { MAX_TERMINALS } from "../../../src/components/gridTabs";
import GridView from "../../../src/components/GridView.vue";
import FullScreenOverlay from "../../../src/components/FullScreenOverlay.vue";
import LaunchedBehindNotice from "../../../src/components/LaunchedBehindNotice.vue";

vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  return { usePubSub: () => ({ subscribe: nothing, onReconnect: nothing, onConnect: nothing }) };
});

const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array<{ uid: number }>, required: true }, expandedUid: { type: Number, default: null } },
  emits: ["run-spare", "cell-shortcut"],
  setup: (_props, { expose }) => {
    expose({ openCanvasFor: () => undefined });
    return () => h("div");
  },
});
const Toolbar = defineComponent({ name: "AppToolbar", emits: ["add-terminal"], setup: () => () => h("div") });
const Panel = defineComponent({
  name: "LaunchPanel",
  emits: ["start", "resume", "run", "launch", "start-remote", "resume-remote"],
  setup: () => () => h("aside", [h("input", { type: "text", "data-field": "panel" })]),
});

/** The grid and the screens beside it, as App.vue has them: one that goes when it is left, or one that is only hidden. */
const GOES: Record<string, string[]> = {
  collections: ["collections", "collectionDetail", "feeds", "feedDetail"],
  github: ["github"],
  board: ["githubBoard"],
  insights: ["githubInsights"],
  documents: ["officeDocuments"],
};
const STAYS = ["skills"];
const App = defineComponent({
  setup: () => {
    const name = computed(() => String(router.currentRoute.value.name));
    return () => [
      h(GridView),
      ...Object.entries(GOES).map(([id, names]) => (names.includes(name.value) ? h("div", { key: id, "data-screen": id }) : null)),
      ...STAYS.map((id) =>
        h(FullScreenOverlay, { key: id, open: name.value === id, regionLabel: id, closeLabel: "close" }, () => h("div", { "data-screen": id })),
      ),
    ];
  },
});

const SCRIPT = { source: "script", index: 0, label: "dev", cwd: "/w" };
const SESSION = "33333333-3333-4333-8333-333333333333";
const PANEL_LAUNCHES = [
  { event: "start", value: { dir: "/w", pick: "shell", choice: null, account: null } },
  { event: "resume", value: { id: SESSION, cwd: "/w", agent: "claude" } },
  { event: "run", value: SCRIPT },
  { event: "launch", value: { launcher: { index: 0, label: "htop" }, cwd: "/w" } },
  { event: "start-remote", value: { host: "far", dir: "/w", agent: "shell" } },
  { event: "resume-remote", value: { host: "far", id: SESSION, cwd: "/w", agent: "claude" } },
];
let wrapper: VueWrapper;
const added: Element[] = [];

const place = () => router.currentRoute.value.name;
const count = (): number => wrapper.findComponent(Grid).props("cells").length;
const panel = () => wrapper.findComponent(Panel);

const mountGrid = async (cells = 2, expanded: number | null = null): Promise<void> => {
  const stored = Array.from({ length: cells }, (_, uid) => {
    const id = `00000000-0000-4000-8000-${String(uid).padStart(12, "0")}`;
    return { uid, id, session: id, cwd: "/w" };
  });
  localStorage.setItem("grid_v2", JSON.stringify({ cells: stored, expanded, page: 0, sortMode: "manual" }));
  await router.push("/terminals");
  wrapper = mount(App, {
    attachTo: document.body,
    global: { stubs: { TerminalGrid: Grid, AppToolbar: Toolbar, LaunchPanel: Panel, SettingsModal: true, OfficeDocumentTabs: true } },
  });
  document.querySelector("[data-v-app]")?.setAttribute("id", "app");
  await flushPromises();
  wrapper.findComponent(Toolbar).vm.$emit("add-terminal");
  await flushPromises();
};
const goTo = async (path: string): Promise<void> => {
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  await router.push(path);
  await flushPromises();
};
const launch = async (event = "start", value: object = { dir: "/w", pick: "shell", choice: null, account: null }, asked?: OnScreen): Promise<void> => {
  panel().vm.$emit(event, value, asked);
  await flushPromises();
};
const screenShown = (): Element => {
  const shown = [...document.querySelectorAll("[data-screen]")].find((screen) => !screen.closest('[style*="display: none"]'));
  return shown ?? document.body;
};
/** A field of the screen in front, written in as the user would. */
const writeIn = (markup: string, text = "half a reply"): HTMLInputElement | HTMLTextAreaElement => {
  const holder = screenShown().appendChild(document.createElement("div"));
  added.push(holder);
  holder.innerHTML = markup;
  return typed(holder.querySelector("input, textarea"), text);
};
function typed(field: Element | null, text: string): HTMLInputElement | HTMLTextAreaElement {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) throw new Error("no text field");
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  return field;
}

beforeEach(() => {
  localStorage.clear();
  dropLaunchedBehind();
  const answer = { cwd: "/w", home: "/w", cwdPresets: [], launchers: [], sessions: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(answer))),
  );
});
afterEach(() => {
  added.splice(0).forEach((holder) => holder.remove());
  wrapper.unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("shows the grid", () => {
  it.each(PANEL_LAUNCHES)("for $event from the panel", async ({ event, value }) => {
    await mountGrid();
    await goTo("/github");
    await launch(event, value);
    expect(count()).toBe(3);
    expect(place()).toBe("terminals");
    expect(panel().exists()).toBe(false);
    expect(launchedBehind.value).toBeNull();
  });

  it("after a reply on the GitHub board, which is kept", async () => {
    await mountGrid();
    await goTo("/github");
    writeIn('<div data-testid="board-cell-reply"><input type="text"></div>');
    await launch();
    expect(place()).toBe("terminals");
  });

  it("for a script from a cell's Run menu, as the palette runs it", async () => {
    await mountGrid();
    await goTo("/github");
    wrapper.findComponent(Grid).vm.$emit("run-spare", 0, SCRIPT);
    await flushPromises();
    expect(count()).toBe(3);
    expect(place()).toBe("terminals");
  });

  it("for a launch that had to wait, over the screen it was asked for on", async () => {
    await mountGrid();
    await goTo("/github");
    const asked = onScreenNow();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await launch("start", undefined, asked);
    expect(place()).toBe("terminals");
  });

  it("over the palette's search, a terminal beside a collection, and what was typed in the panel itself", async () => {
    await mountGrid();
    await goTo("/github");
    const palette = document.body.appendChild(document.createElement("input"));
    added.push(palette);
    typed(palette, "htop");
    writeIn('<textarea class="xterm-helper-textarea"></textarea>');
    typed(document.querySelector("[data-field=panel]"), "/w/other");
    await launch();
    expect(place()).toBe("terminals");
  });

  it("over the office's documents, after something was typed in its chat, which is the grid", async () => {
    await mountGrid();
    await goTo("/office");
    writeIn("<textarea></textarea>");
    await goTo("/office/documents");
    await launch();
    expect(launchedBehind.value).toBeNull();
    expect(place()).toBe("terminals");
  });

  it("over a screen nothing was entered in since it came in front, though the one before keeps a draft", async () => {
    await mountGrid();
    await goTo("/skills");
    writeIn("<textarea></textarea>");
    await goTo("/github");
    await launch();
    expect(place()).toBe("terminals");
  });
});

/** A field inside a plugin's frame, as PluginFrame.vue puts it there. */
const writeInPlugin = (markup: string): void => {
  const frame = screenShown().appendChild(document.createElement("div"));
  added.push(frame);
  const shadow = frame.attachShadow({ mode: "open" });
  shadow.innerHTML = markup;
  typed(shadow.firstElementChild, markup.includes("date") ? "2026-12-24" : "half a memo");
};

describe("the note", () => {
  const region = () => notice.get("[data-testid=launched-behind-notice]");
  const shown = (): string => region().text();
  let notice: VueWrapper;
  beforeEach(async () => {
    await mountGrid();
    await goTo("/github");
    writeIn("<textarea></textarea>");
    notice = mount(LaunchedBehindNotice, { attachTo: document.body });
    vi.useFakeTimers();
  });
  afterEach(() => notice.unmount());
  const runScript = async (): Promise<void> => {
    wrapper.findComponent(Grid).vm.$emit("run-spare", 0, SCRIPT);
    await vi.advanceTimersByTimeAsync(0);
  };

  it("is read out, for a script too, and goes by itself", async () => {
    expect(region().attributes()).toMatchObject({ role: "status", "aria-live": "polite" });
    expect(shown()).toBe("");
    await runScript();
    expect(place()).toBe("github");
    expect(shown()).toContain("is in the grid");
    await vi.advanceTimersByTimeAsync(7_999);
    expect(shown()).not.toBe("");
    await vi.advanceTimersByTimeAsync(1);
    expect(shown()).toBe("");
  });

  it("is a new one for the next launch, with its own time", async () => {
    await runScript();
    const first = region().element.firstElementChild;
    await vi.advanceTimersByTimeAsync(5_000);
    await runScript();
    expect(region().element.firstElementChild).not.toBe(first);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(shown()).not.toBe("");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(shown()).toBe("");
  });

  it("goes with the screen it was over", async () => {
    await runScript();
    await router.push("/terminals");
    await vi.advanceTimersByTimeAsync(0);
    expect(shown()).toBe("");
  });
});

it("leaves the office's chat, which is the grid itself, in front", async () => {
  await mountGrid();
  await goTo("/office");
  await launch();
  expect(place()).toBe("office");
  expect(launchedBehind.value).toBeNull();
});

describe("leaves the screen in front", () => {
  it("on coming back to one that was only hidden, though the field written in was replaced", async () => {
    await mountGrid();
    await goTo("/skills");
    writeIn("<textarea></textarea>").remove();
    await goTo("/github");
    await goTo("/skills");
    await launch();
    expect(place()).toBe("skills");
  });

  it.each([
    ["the same one, made anew", "/collections", "/terminals", "/collections"],
    ["another one of GitHub's", "/github/insights", "/github", "/github/board"],
  ])("not for what went with a screen that was left: %s", async (_which, written, between, path) => {
    await mountGrid();
    await goTo(written);
    writeIn("<textarea></textarea>");
    await goTo(between);
    await goTo(path);
    await launch();
    expect(place()).toBe("terminals");
    expect(launchedBehind.value).toBeNull();
  });

  describe.each([
    ["tiles", null],
    ["an enlarged terminal", 1],
  ])("over %s", (_grid, expanded) => {
    const LAUNCHES: Array<[string, () => void]> = [
      ...PANEL_LAUNCHES.map(({ event, value }): [string, () => void] => [`${event} from the panel`, () => panel().vm.$emit(event, value)]),
      ["a script", () => wrapper.findComponent(Grid).vm.$emit("run-spare", 0, SCRIPT)],
      ["a terminal beside another", () => wrapper.findComponent(Grid).vm.$emit("cell-shortcut", 0, "terminal-new-adjacent")],
    ];
    it.each(LAUNCHES)("for %s", async (_name, choose) => {
      await mountGrid(2, expanded);
      await goTo("/github");
      writeIn("<textarea></textarea>");
      choose();
      await flushPromises();
      expect(count()).toBe(3);
      expect(place()).toBe("github");
      expect(launchedBehind.value).not.toBeNull();
    });
    it("for a launch that waited while it was written", async () => {
      await mountGrid(2, expanded);
      await goTo("/github");
      const asked = onScreenNow();
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      const field = writeIn("<textarea></textarea>");
      field.dispatchEvent(new Event("keydown", { bubbles: true }));
      await launch("start", undefined, asked);
      expect(place()).toBe("github");
      expect(document.activeElement).toBe(field);
      expect(wrapper.findComponent(Grid).props("expandedUid")).toBe(expanded);
      expect(launchedBehind.value).not.toBeNull();
    });
  });

  const stays = async (): Promise<void> => {
    await launch();
    expect(place()).toBe("collections");
    expect(count()).toBe(3);
    expect(launchedBehind.value).not.toBeNull();
  };

  it.each(['<input type="text">', "<textarea></textarea>", '<input type="date">'])("once something is entered in a plugin's view in it: %s", async (markup) => {
    await mountGrid();
    await goTo("/collections");
    writeInPlugin(markup);
    await stays();
  });

  it("once something is picked from a list in it", async () => {
    await mountGrid();
    await goTo("/collections");
    const list = document.createElement("select");
    added.push(list);
    screenShown().append(list);
    list.dispatchEvent(new Event("input", { bubbles: true }));
    await launch();
    expect(place()).toBe("collections");
  });

  // A date tells nothing until it is whole.
  it.each([
    { markup: '<input type="date">', init: { key: "1" }, name: "collections" },
    { markup: '<input type="datetime-local">', init: { key: "ArrowUp" }, name: "collections" },
    { markup: '<input type="date">', init: { key: "Tab" }, name: "terminals" },
    { markup: '<input type="date">', init: { key: "c", metaKey: true }, name: "terminals" },
    { markup: '<input type="date">', init: { key: "c", ctrlKey: true }, name: "terminals" },
    { markup: '<input type="date">', init: { key: "c", altKey: true }, name: "terminals" },
    { markup: '<input type="text">', init: { key: "ArrowUp" }, name: "terminals" },
    { markup: "<button></button>", init: { key: "1" }, name: "terminals" },
  ])("$name, after $init in $markup with no input event", async ({ markup, init, name }) => {
    await mountGrid();
    await goTo("/collections");
    const host = screenShown().appendChild(document.createElement("div"));
    added.push(host);
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = markup;
    shadow.firstElementChild?.dispatchEvent(new KeyboardEvent("keydown", { ...init, bubbles: true, composed: true }));
    await launch();
    expect(place()).toBe(name);
  });

  it("not for a key event without a key, as a browser filling in a form sends", async () => {
    await mountGrid();
    await goTo("/collections");
    const field = screenShown().appendChild(document.createElement("input"));
    added.push(field);
    const failed = vi.fn((event: ErrorEvent) => event.preventDefault());
    window.addEventListener("error", failed);
    field.dispatchEvent(new Event("keydown", { bubbles: true }));
    window.removeEventListener("error", failed);
    expect(failed).not.toHaveBeenCalled();
    await launch();
    expect(place()).toBe("terminals");
  });

  it("though the field it was entered in is gone, as when a row before it is removed", async () => {
    await mountGrid();
    await goTo("/collections");
    const field = writeIn("<textarea></textarea>");
    field.remove();
    expect(field.isConnected).toBe(false);
    await stays();
  });

  it.each([
    ["/collections/books", "collectionDetail"],
    ["/feeds/news", "feedDetail"],
  ])("when another part of the same screen was opened since: %s", async (path, name) => {
    await mountGrid();
    await goTo("/collections");
    writeIn("<textarea></textarea>").remove();
    await goTo(path);
    await launch();
    expect(place()).toBe(name);
  });

  it.each([
    ["in the page", (frame: Element) => screenShown().append(frame)],
    [
      "in a plugin's view",
      (frame: Element) => {
        const host = screenShown().appendChild(document.createElement("div"));
        added.push(host);
        host.attachShadow({ mode: "open" }).append(frame);
      },
    ],
  ])("once an embedded page has the keyboard, which reports nothing it is given: %s", async (_where, put) => {
    await mountGrid();
    await goTo("/collections");
    const frame = document.createElement("iframe");
    added.push(frame);
    put(frame);
    frame.focus();
    window.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve));
    await stays();
  });

  it("not because the browser itself lost the keyboard", async () => {
    await mountGrid();
    await goTo("/collections");
    const button = document.createElement("button");
    added.push(button);
    screenShown().append(button);
    button.focus();
    window.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve));
    await launch();
    expect(place()).toBe("terminals");
  });

  it.each(['<input type="text">', "<textarea></textarea>"])("once something is entered in it, and says so: %s", async (markup) => {
    await mountGrid();
    await goTo("/github");
    vi.useFakeTimers();
    const field = writeIn(markup);
    field.blur();
    panel().vm.$emit("start", { dir: "/w", pick: "shell", choice: null, account: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(count()).toBe(3);
    expect(place()).toBe("github");
    expect(panel().exists()).toBe(false);
    expect(launchedBehind.value).not.toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(launchedBehind.value).toBeNull();
  });

  it.each([
    ["and says nothing of what was not entered", false],
    ["and says so when something was entered there", true],
  ])("when a launch that had to wait ends after the user went there, %s", async (_says, entered) => {
    await mountGrid();
    const asked = onScreenNow();
    await goTo("/github");
    if (entered) writeIn("<textarea></textarea>");
    await launch("start", undefined, asked);
    expect(count()).toBe(3);
    expect(place()).toBe("github");
    expect(launchedBehind.value !== null).toBe(entered);
  });

  it("when the grid is full and nothing was placed", async () => {
    await mountGrid(MAX_TERMINALS - 1);
    wrapper.findComponent(Grid).vm.$emit("run-spare", 0, SCRIPT);
    await flushPromises();
    await goTo("/github");
    await launch();
    expect(place()).toBe("github");
    expect(panel().exists()).toBe(true);
    writeIn("<textarea></textarea>");
    wrapper.findComponent(Grid).vm.$emit("run-spare", 0, SCRIPT);
    await flushPromises();
    expect(place()).toBe("github");
    expect(launchedBehind.value).toBeNull();
  });
});

it("says nothing in the office's chat of what was entered in its documents", async () => {
  await mountGrid();
  await goTo("/office/documents");
  writeIn("<textarea></textarea>");
  const asked = onScreenNow();
  await goTo("/office");
  await launch("start", undefined, asked);
  expect(place()).toBe("office");
  expect(launchedBehind.value).toBeNull();
});

it("says nothing in the grid itself, whatever is written there", async () => {
  await mountGrid();
  writeIn("<textarea></textarea>");
  await launch();
  expect(place()).toBe("terminals");
  expect(launchedBehind.value).toBeNull();
});
