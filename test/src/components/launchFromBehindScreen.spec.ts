// A terminal launched by hand while another screen is in front of the grid (#4320).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { router } from "../../../src/router";
import { onScreenNow, type OnScreen } from "../../../src/composables/onScreen";
import { dropLaunchedBehind, launchedBehind } from "../../../src/composables/showLaunched";
import { MAX_TERMINALS } from "../../../src/components/gridTabs";
import GridView from "../../../src/components/GridView.vue";
import LaunchedBehindNotice from "../../../src/components/LaunchedBehindNotice.vue";
import FullScreenOverlay from "../../../src/components/FullScreenOverlay.vue";

vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  return { usePubSub: () => ({ subscribe: nothing, onReconnect: nothing, onConnect: nothing }) };
});

const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array<{ uid: number }>, required: true }, expandedUid: { type: Number, default: null } },
  emits: ["run-spare"],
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

const SCRIPT = { source: "script", index: 0, label: "dev", cwd: "/w" };
const SESSION = "33333333-3333-4333-8333-333333333333";
let wrapper: VueWrapper;
const added: Element[] = [];

const place = () => router.currentRoute.value.name;
const count = (): number => wrapper.findComponent(Grid).props("cells").length;
const panel = () => wrapper.findComponent(Panel);

const mountGrid = async (cells = 2): Promise<void> => {
  const stored = Array.from({ length: cells }, (_, uid) => {
    const id = `00000000-0000-4000-8000-${String(uid).padStart(12, "0")}`;
    return { uid, id, session: id, cwd: "/w" };
  });
  localStorage.setItem("grid_v2", JSON.stringify({ cells: stored, expanded: null, page: 0, sortMode: "manual" }));
  await router.push("/terminals");
  wrapper = mount(GridView, {
    attachTo: document.body,
    global: { stubs: { TerminalGrid: Grid, AppToolbar: Toolbar, LaunchPanel: Panel, SettingsModal: true, OfficeDocumentTabs: true } },
  });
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
/** A field of the screen in front, written in as the user would. */
const writeIn = (markup: string, text = "half a reply"): HTMLInputElement | HTMLTextAreaElement => {
  const holder = document.body.appendChild(document.createElement("div"));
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
  it.each([
    { event: "start", value: { dir: "/w", pick: "shell", choice: null, account: null } },
    { event: "resume", value: { id: SESSION, cwd: "/w", agent: "claude" } },
    { event: "run", value: SCRIPT },
    { event: "launch", value: { launcher: { index: 0, label: "htop" }, cwd: "/w" } },
    { event: "start-remote", value: { host: "far", dir: "/w", agent: "shell" } },
    { event: "resume-remote", value: { host: "far", id: SESSION, cwd: "/w", agent: "claude" } },
  ])("for $event from the panel", async ({ event, value }) => {
    await mountGrid();
    await goTo("/github");
    await launch(event, value);
    expect(count()).toBe(3);
    expect(place()).toBe("terminals");
    expect(panel().exists()).toBe(false);
    expect(launchedBehind.value).toBeNull();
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
    writeIn('<div data-testid="command-palette"><input type="text"></div>');
    writeIn('<textarea class="xterm-helper-textarea"></textarea>');
    typed(document.querySelector("[data-field=panel]"), "/w/other");
    await launch();
    expect(place()).toBe("terminals");
  });

  it("over a screen nothing was entered in since it came in front", async () => {
    await mountGrid();
    await goTo("/collections");
    writeIn("<textarea></textarea>");
    await goTo("/github");
    await launch();
    expect(place()).toBe("terminals");
  });
});

/** A field inside a plugin's frame, as PluginFrame.vue puts it there. */
const writeInPlugin = (markup: string): void => {
  const frame = document.body.appendChild(document.createElement("div"));
  added.push(frame);
  const shadow = frame.attachShadow({ mode: "open" });
  shadow.innerHTML = markup;
  typed(shadow.firstElementChild, markup.includes("date") ? "2026-12-24" : "half a memo");
};

it("shows the grid over a screen that is only hidden when it is closed, and what is in it stays", async () => {
  await mountGrid();
  await goTo("/rooms");
  const screen = mount(FullScreenOverlay, {
    attachTo: document.body,
    props: { open: true, regionLabel: "Rooms", closeLabel: "Close" },
    slots: { default: "<textarea></textarea>" },
  });
  const field = typed(document.querySelector("textarea"), "half a reply");
  await launch();
  expect(place()).toBe("terminals");
  await screen.setProps({ open: false });
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe("half a reply");
  // Closed, it says nothing about the screen in front of it.
  await goTo("/github");
  writeIn("<textarea></textarea>");
  wrapper.findComponent(Toolbar).vm.$emit("add-terminal");
  await flushPromises();
  await launch();
  expect(place()).toBe("github");
  screen.unmount();
});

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
    expect(shown()).toContain("opened in the grid");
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
    writeIn("<textarea></textarea>");
    await goTo(path);
    await launch();
    expect(place()).toBe(name);
  });

  it.each([
    ["in the page", (frame: Element) => document.body.append(frame)],
    [
      "in a plugin's view",
      (frame: Element) => {
        const host = document.body.appendChild(document.createElement("div"));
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

  it("when a launch that had to wait ends after the user went there", async () => {
    await mountGrid();
    const asked = onScreenNow();
    await goTo("/github");
    await launch("start", undefined, asked);
    expect(count()).toBe(3);
    expect(place()).toBe("github");
    expect(launchedBehind.value).toBeNull();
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

it("says nothing in the grid itself, whatever is written there", async () => {
  await mountGrid();
  writeIn("<textarea></textarea>");
  await launch();
  expect(place()).toBe("terminals");
  expect(launchedBehind.value).toBeNull();
});
