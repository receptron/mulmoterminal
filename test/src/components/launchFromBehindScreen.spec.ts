// A terminal launched by hand while another screen is in front of the grid (#4320).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { router } from "../../../src/router";
import { onScreenNow, type OnScreen } from "../../../src/composables/onScreen";
import { dropLaunchedBehind, launchedBehind } from "../../../src/composables/showLaunched";
import { MAX_TERMINALS } from "../../../src/components/gridTabs";
import GridView from "../../../src/components/GridView.vue";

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
  return typed(holder.firstElementChild, text);
};
function typed(field: Element | null, text: string): HTMLInputElement | HTMLTextAreaElement {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) throw new Error("no text field");
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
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
  ])("for $event from the panel", async ({ event, value }) => {
    await mountGrid();
    await goTo("/github");
    await launch(event, value);
    expect(count()).toBe(3);
    expect(place()).toBe("terminals");
    expect(panel().exists()).toBe(false);
    expect(launchedBehind.value).toBe(false);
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

  it.each([
    ["a search", '<input type="search">'],
    ["the palette's own field", '<input type="text" role="combobox">'],
  ])("over text that is only looked for: %s", async (_what, markup) => {
    await mountGrid();
    await goTo("/github");
    writeIn(markup);
    await launch();
    expect(place()).toBe("terminals");
  });

  it("over a reply that was sent, and over what was typed in the panel itself", async () => {
    await mountGrid();
    await goTo("/github");
    typed(writeIn('<input type="text">'), "");
    typed(document.querySelector("[data-field=panel]"), "/w/other");
    await launch();
    expect(place()).toBe("terminals");
  });
});

describe("leaves the screen in front", () => {
  it.each(['<input type="text">', "<textarea></textarea>"])("while something is written in it, and says so: %s", async (markup) => {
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
    expect(launchedBehind.value).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(launchedBehind.value).toBe(false);
  });

  it("when a launch that had to wait ends after the user went there", async () => {
    await mountGrid();
    const asked = onScreenNow();
    await goTo("/github");
    await launch("start", undefined, asked);
    expect(count()).toBe(3);
    expect(place()).toBe("github");
    expect(launchedBehind.value).toBe(false);
  });

  it("when the grid is full and nothing was placed", async () => {
    await mountGrid(MAX_TERMINALS - 1);
    wrapper.findComponent(Grid).vm.$emit("run-spare", 0, SCRIPT);
    await flushPromises();
    await goTo("/github");
    await launch();
    expect(place()).toBe("github");
    expect(panel().exists()).toBe(true);
    wrapper.findComponent(Grid).vm.$emit("run-spare", 0, SCRIPT);
    await flushPromises();
    expect(place()).toBe("github");
  });
});

it("says nothing in the grid itself, whatever is written there", async () => {
  await mountGrid();
  writeIn("<textarea></textarea>");
  await launch();
  expect(place()).toBe("terminals");
  expect(launchedBehind.value).toBe(false);
});
