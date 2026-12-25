// Each wait of the launch panel, through the real panel and forms: the screen is noted at the press, before the wait (#4290).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { router } from "../../../src/router";
import { DIR_SUGGEST_ROUTE } from "../../../common/dirSuggest";
import { CREATE_DIR_ROUTE } from "../../../common/missingDir";
import { setMissingDirMode } from "../../../src/composables/missingDirMode";
import GridView from "../../../src/components/GridView.vue";

vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  return { usePubSub: () => ({ subscribe: nothing, onReconnect: nothing, onConnect: nothing }) };
});

type Shown = { uid: number; session: string | null; cwd: string | null; autoStart?: boolean; remoteHost?: string };
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array<Shown>, required: true }, expandedUid: { type: Number, default: null } },
  emits: ["toggle-expand", "new-here"],
  setup: (_, { expose }) => {
    expose({ openCanvasFor: () => undefined });
    return () => h("div");
  },
});

const REPO = "/repo";
const NEW_TREE = "/wt/new";
const OLD_TREE = "/wt/old";
const RESUMED = "33333333-3333-4333-8333-333333333333";
const REMOTE_SETTLES_MS = 350;
let wrapper: VueWrapper;
/** The request held back, and what lets it go. */
let held: (url: string, method: string) => boolean;
let release: () => void;
let gate: Promise<void>;
let session: object | null;
let typedDirExists: boolean;

const answerFor = (url: string): unknown => {
  if (url.includes("/worktrees/create")) return { path: NEW_TREE, branch: "agent/new" };
  if (url.includes("/worktrees"))
    return { isGit: true, base: "main", worktrees: [{ path: OLD_TREE, branch: "agent/old", task: "old", dirty: false, session }] };
  if (url.includes("/api/remote-hosts")) return { hosts: [{ id: "lx", label: "Linux box", state: "reachable", version: "1.0.0" }], rejected: [] };
  if (url.startsWith("/remote/lx/dirs") || url.endsWith("/dirs")) return { cwd: null, presets: [] };
  if (url.includes("/api/gui-mcp-groups")) return { groups: [] };
  if (url.startsWith(DIR_SUGGEST_ROUTE)) return { exists: typedDirExists, suggestions: [] };
  return { cwd: "/workspace", home: "/home", cwdPresets: [], launchers: [{ label: "Dev", command: "yarn dev" }], sessions: [] };
};

beforeEach(async () => {
  session = null;
  typedDirExists = true;
  held = () => false;
  gate = new Promise((resolve) => (release = resolve));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (held(url, init?.method ?? "GET")) await gate;
      return new Response(JSON.stringify(answerFor(url)));
    }),
  );
  const cells = [0, 1].map((uid) => ({
    uid,
    id: `00000000-0000-4000-8000-00000000000${uid}`,
    session: `0000000${uid}-0000-4000-8000-000000000000`,
    cwd: REPO,
  }));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded: 0, page: 0, sortMode: "manual" }));
  await router.push("/terminals");
  wrapper = mount(GridView, {
    attachTo: document.body,
    global: { stubs: { TerminalGrid: Grid, AppToolbar: true, SettingsModal: true, OfficeDocumentTabs: true } },
  });
  await flushPromises();
  grid().vm.$emit("new-here", 0);
  await flushPromises();
});
afterEach(() => {
  setMissingDirMode(undefined);
  wrapper.unmount();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const at = (id: string) => wrapper.find(`[data-testid="${id}"]`);
const grid = () => wrapper.findComponent(Grid);
const panel = () => wrapper.findComponent({ name: "LaunchPanel" });
const press = async (id: string): Promise<void> => {
  at(id).element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  await at(id).trigger("click");
  await flushPromises();
};

const typeAndEnter = async (): Promise<void> => {
  held = (url) => url.startsWith(DIR_SUGGEST_ROUTE);
  await at("cell-dir-input").setValue("/typed");
  await at("cell-dir-input").trigger("keydown", { key: "Enter" });
};
const makeTypedDir = async (): Promise<void> => {
  held = (url) => url.startsWith(CREATE_DIR_ROUTE);
  await press("missing-dir-create");
};
const makeDirForAgent = async (): Promise<void> => {
  typedDirExists = false;
  await at("cell-dir-input").setValue("/made");
  await at("cell-dir-input").trigger("keydown", { key: "Enter" });
  await flushPromises();
  await makeTypedDir();
};
const makeDirForCommand = async (): Promise<void> => {
  typedDirExists = false;
  await at("cell-dir-input").setValue("/made");
  const chip = panel()
    .findAll("button")
    .find((button) => button.text().includes("Dev"));
  await chip?.trigger("click");
  await flushPromises();
  await makeTypedDir();
};
const makeDirUnasked = async (): Promise<void> => {
  typedDirExists = false;
  setMissingDirMode("create");
  held = (url) => url.startsWith(DIR_SUGGEST_ROUTE);
  await at("cell-dir-input").setValue("/made");
  await at("cell-dir-input").trigger("keydown", { key: "Enter" });
};
const createTree = async (): Promise<void> => {
  held = (url) => url.includes("/worktrees/create");
  await at("wt-task").setValue("new");
  await press("wt-start");
};
const openTree = async (): Promise<void> => {
  held = (url) => url.includes("/api/gui-mcp-groups") && url.includes(encodeURIComponent(OLD_TREE));
  await press("worktree-reuse");
};
const openTreeWithSession = async (): Promise<void> => {
  session = { id: RESUMED, agent: "claude", attached: false };
  panel().vm.$emit("close");
  await flushPromises();
  grid().vm.$emit("new-here", 0);
  await flushPromises();
  await openTree();
};
const createRemoteTree = async (): Promise<void> => {
  await press("remote-host-lx");
  await at("cell-dir-input").setValue("/srv/app");
  await new Promise((resolve) => setTimeout(resolve, REMOTE_SETTLES_MS));
  await flushPromises();
  held = (url) => url.includes("/worktrees/create");
  await at("remote-wt-task").setValue("new");
  await press("remote-wt-start");
};

const WAITS = [
  { wait: "a typed folder being checked", ask: typeAndEnter, made: { cwd: "/typed", autoStart: true } },
  { wait: "a missing folder being made", ask: makeDirForAgent, made: { cwd: "/made", autoStart: true } },
  { wait: "a missing folder being made for a launch command", ask: makeDirForCommand, made: { cwd: "/made", launcher: { index: 0, label: "Dev" } } },
  { wait: "a missing folder looked for and made without asking", ask: makeDirUnasked, made: { cwd: "/made", autoStart: true } },
  { wait: "a new worktree", ask: createTree, made: { cwd: NEW_TREE, autoStart: true } },
  { wait: "a worktree's tools", ask: openTree, made: { cwd: OLD_TREE, autoStart: true } },
  { wait: "the tools of a worktree with a session", ask: openTreeWithSession, made: { cwd: OLD_TREE, session: RESUMED } },
  { wait: "a new worktree on a remote host", ask: createRemoteTree, made: { cwd: NEW_TREE, remoteHost: "lx" } },
];

it.each(WAITS)("a terminal enlarged during it stays: $wait", async ({ ask, made }) => {
  await ask();
  await flushPromises();
  expect(grid().props("cells")).toHaveLength(2);
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  grid().vm.$emit("toggle-expand", 1);
  await flushPromises();
  release();
  await vi.waitFor(() => expect(grid().props("cells")).toHaveLength(3));
  await flushPromises();
  expect(grid().props("cells")).toContainEqual(expect.objectContaining(made));
  expect(grid().props("expandedUid")).toBe(1);
  expect(panel().exists()).toBe(false);
});

it.each(WAITS)("the new terminal is shown when nothing else was gone to: $wait", async ({ ask, made }) => {
  await ask();
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  release();
  await vi.waitFor(() => expect(grid().props("cells")).toHaveLength(3));
  await flushPromises();
  const shown = grid()
    .props("cells")
    .find((cell: Shown) => cell.uid === grid().props("expandedUid"));
  expect(shown).toMatchObject(made);
});

it.each(WAITS)("a screen gone to during it stays: $wait", async ({ ask, made }) => {
  await ask();
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  await router.push("/github");
  release();
  await vi.waitFor(() => expect(grid().props("cells")).toHaveLength(3));
  await flushPromises();
  expect(grid().props("cells")).toContainEqual(expect.objectContaining(made));
  expect(router.currentRoute.value.name).toBe("github");
});

it.each(WAITS)("asked for over another screen, the grid comes to the front: $wait", async ({ ask }) => {
  await router.push("/github");
  await ask();
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(router.currentRoute.value.name).toBe("github");
  release();
  await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("terminals"));
  expect(grid().props("cells")).toHaveLength(3);
});

// On the tiles too, where the new terminal's page is turned to under that screen.
it.each(WAITS)("a screen gone to during it stays over the tiles: $wait", async ({ ask }) => {
  grid().vm.$emit("toggle-expand", 0);
  await flushPromises();
  expect(grid().props("expandedUid")).toBeNull();
  await ask();
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  await router.push("/github");
  release();
  await vi.waitFor(() => expect(grid().props("cells")).toHaveLength(3));
  await flushPromises();
  expect(router.currentRoute.value.name).toBe("github");
});
