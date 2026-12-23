// A chat still being started while the user goes elsewhere: the real grid, launcher and router together (#4267).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, watch } from "vue";
import { router } from "../../../src/router";
import { officeMode } from "../../../src/composables/officeMode";
import { useOfficeChats } from "../../../src/composables/officeChats";
import { startCollectionChat } from "../../../src/composables/useChatLauncher";
import { MAX_TERMINALS } from "../../../src/components/gridTabs";
import {
  activateCollectionChat,
  collectionChatsFor,
  forgetEndedChat,
  holdCollectionChat,
  resetCollectionChats,
} from "../../../src/composables/collectionChatSessions";
import { popCollectionSurface, pushCollectionSurface, type CollectionSurface } from "../../../src/composables/collectionSurface";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { browseSetSelectedId, currentCollectionChatKey } from "../../../src/composables/useCollectionBrowse";
import { enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { makeCollectionUi } from "../../../src/composables/collectionUi";
import { openHelpChat } from "../../../src/components/helpChat";
import GridView from "../../../src/components/GridView.vue";

/** What each channel's subscribers are, for a push from the server. */
const { channels } = vi.hoisted(() => ({ channels: new Map<string, Set<(data: unknown) => void>>() }));
vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  const subscribe = (channel: string, heard: (data: unknown) => void) => {
    channels.set(channel, (channels.get(channel) ?? new Set()).add(heard));
    return () => channels.get(channel)?.delete(heard);
  };
  return { usePubSub: () => ({ subscribe, onReconnect: nothing, onConnect: nothing }) };
});
/** The terminals told to take the keyboard, by slot. */
const { typedIn } = vi.hoisted(() => ({ typedIn: [] as string[] }));
vi.mock("../../../src/composables/useTerminalConnections", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  focus: (slot: string) => typedIn.push(slot),
}));
const push = async (channel: string, data: unknown): Promise<void> => {
  [...(channels.get(channel) ?? [])].forEach((heard) => heard(data));
  await flushPromises();
};

const FIRST = "11111111-1111-4111-8111-111111111111";
const CHOSEN = "22222222-2222-4222-8222-222222222222";
const STARTED = ["88888888-8888-4888-8888-888888888888", "99999999-9999-4999-8999-999999999999"] as const;
const [STARTED_FIRST, STARTED_SECOND] = STARTED;
let ready: ((session: string) => void)[];
let wrapper: VueWrapper;
const canvases: { uid: number; wanted: () => boolean }[] = [];
/** The sessions the server has without a cell. */
let unplaced: object[];
/** The host's answers to a collection's action. */
let prompts: ((prompt: string) => void)[];
/** The config, and the card put in a new chat's canvas, held back when set. */
let configured: Promise<void>;
let seeded: Promise<void>;
/** The cells that came on screen, and whether a terminal in them may take the keyboard. */
const mayType = new Map<string, boolean>();

type Shown = { uid: number; id: string; session: string | null };
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array<Shown>, required: true }, expandedUid: { type: Number, default: null } },
  emits: ["toggle-expand"],
  setup(props, { expose }) {
    expose({ openCanvasFor: (uid: number, _enlarge: boolean, wanted: () => boolean) => canvases.push({ uid, wanted }) });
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
  if (url.includes("/actions/")) return { prompt: await new Promise<string>((resolve) => prompts.push(resolve)) };
  if (url.includes("/api/config")) await configured;
  if (url.includes("/api/agent/toolResult")) await seeded;
  if (url.includes("/api/config")) return { cwd: "/w", home: "/w", cwdPresets: [], launchers: [] };
  if (url.includes("unplaced")) return { sessions: unplaced };
  return { sessions: [FIRST, CHOSEN].map((id) => ({ id, title: id, mtime: 1 })), cwd: "/w", collections: [{ slug: "works" }] };
};

const sessionsOf = (count: number): string[] => Array.from({ length: count }, (_, n) => `000000${String(n).padStart(2, "0")}-0000-4000-8000-000000000000`);

const storeGrid = (sessions: string[], expanded: number | null, page = 0): void => {
  const cells = sessions.map((session, uid) => ({ uid, id: `00000000-0000-4000-8000-${String(uid).padStart(12, "0")}`, session, cwd: "/w" }));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded, page, sortMode: "manual" }));
};

const show = async (path: string): Promise<void> => {
  await router.push(path);
  wrapper = mount(GridView, {
    global: { stubs: { TerminalGrid: Grid, AppToolbar: true, SettingsModal: true, OfficeDocumentTabs: true, GridPageTabs: false } },
  });
  await flushPromises();
};

const grid = () => wrapper.findComponent(Grid);
const cells = (): Shown[] => grid().props("cells");
const onScreen = (): string | null | undefined => cells().find((cell) => cell.uid === grid().props("expandedUid"))?.session;
const place = () => router.currentRoute.value.name;
/** A press, which goes before anything the user chooses. */
const press = (type = "pointerdown"): boolean => document.body.dispatchEvent(new Event(type, { bubbles: true }));
const go = async (path: string): Promise<void> => {
  press();
  await router.push(path);
  await flushPromises();
};
const enlarge = async (uid: number, by?: string): Promise<void> => {
  press(by);
  grid().vm.$emit("toggle-expand", uid);
  await flushPromises();
};

/** What the bar's list of chats does. */
const chooseInOffice = async (): Promise<void> => {
  const office = useOfficeChats();
  await office.load();
  const row = office.chats.value.find((chat) => chat.id === CHOSEN);
  if (!row) throw new Error("the chosen conversation is not listed");
  press();
  office.open(row);
  await go("/office");
};

/** What the server was asked to start. */
const askedBody = () => JSON.parse(String(vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes("spawnBackgroundChat"))?.[1]?.body));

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
  resetCollectionChats();
  ready = [];
  prompts = [];
  unplaced = [];
  configured = Promise.resolve();
  seeded = Promise.resolve();
  typedIn.length = 0;
  channels.clear();
  canvases.length = 0;
  mayType.clear();
  storeGrid([FIRST, CHOSEN], 0);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(await answerFor(String(input))))),
  );
});
afterEach(async () => {
  wrapper.unmount();
  vi.unstubAllGlobals();
  await router.push("/terminals");
  officeMode.value = false;
});

const skill = () => startCollectionChat("/mulmoterminal-theme");
const collection = () => startCollectionChat("/works tidy up");

describe("a conversation chosen while a chat is starting", () => {
  it.each([
    ["Help", "/office", openHelpChat],
    ["a Settings skill", "/office", skill],
    ["a collection", "/collections/works", collection],
  ])("stays on screen in the office: %s", async (_from, from, ask) => {
    await show("/office");
    await router.push(from);
    const finish = await start(ask);
    await chooseInOffice();
    await finish();
    expect(place()).toBe("office");
    expect(onScreen()).toBe(CHOSEN);
    expect(cells().map((cell) => cell.session)).toContain(STARTED_FIRST);
    expect(canvases).toEqual([]);
    expect(mayType.get(STARTED_FIRST)).toBe(false);
  });

  // A click alone is what some assistive tools send.
  it.each(["pointerdown", "keydown", "click"])("stays on screen in the terminals, chosen by a %s", async (by) => {
    await show("/terminals");
    const finish = await start(openHelpChat);
    await enlarge(1, by);
    await finish();
    expect(onScreen()).toBe(CHOSEN);
    expect(cells().map((cell) => cell.session)).toContain(STARTED_FIRST);
  });
});

it("leaves the screen opened while a chat is starting", async () => {
  await show("/office");
  const finish = await start(openHelpChat);
  await go("/office/documents");
  await finish();
  expect(place()).toBe("officeDocuments");
  await router.push("/office");
  expect(onScreen()).toBe(FIRST);
});

it("leaves the tiles the user went back to on the page they were on", async () => {
  storeGrid(sessionsOf(9), 0);
  await show("/terminals");
  const finish = await start(openHelpChat);
  await enlarge(0);
  await finish();
  expect(grid().props("expandedUid")).toBeNull();
  expect(cells()).toHaveLength(9);
  expect(cells().map((cell) => cell.session)).not.toContain(STARTED_FIRST);
});

it("leaves the page of tiles the user turned to", async () => {
  storeGrid(sessionsOf(11), null, 1);
  await show("/terminals");
  const finish = await start(openHelpChat);
  expect(cells()).toHaveLength(2);
  press();
  wrapper.findComponent({ name: "GridPageTabs" }).vm.$emit("switch", 0);
  await flushPromises();
  await finish();
  expect(cells()).toHaveLength(9);
});

describe("when the user stays where they asked", () => {
  it.each([
    ["the office", "/office", "office"],
    ["the documents", "/office/documents", "office"],
    ["the terminals", "/terminals", "terminals"],
    ["another screen", "/github/board", "terminals"],
  ])("the chat is shown: %s", async (_where, from, then) => {
    await show("/terminals");
    await router.push(from);
    const finish = await start(openHelpChat);
    await finish();
    expect(place()).toBe(then);
    expect(onScreen()).toBe(STARTED_FIRST);
    expect(mayType.get(STARTED_FIRST)).toBe(true);
  });

  it("a collection's chat is placed with its canvas, and the collection stays", async () => {
    await show("/office");
    await router.push("/collections/works");
    const finish = await start(collection);
    await finish();
    expect(place()).toBe("collectionDetail");
    expect(onScreen()).toBe(STARTED_FIRST);
    expect(canvases).toHaveLength(1);
  });
});

it("shows the first of two chats to be ready, and leaves it there for the second", async () => {
  await show("/office");
  const finishFirst = await start(openHelpChat);
  const finishSecond = await start(skill);
  await finishSecond(STARTED_SECOND);
  expect(onScreen()).toBe(STARTED_SECOND);
  await finishFirst(STARTED_FIRST);
  expect(onScreen()).toBe(STARTED_SECOND);
  expect(cells().map((cell) => cell.session)).toEqual(expect.arrayContaining([...STARTED]));
});

it("leaves the first of two chats on the tiles, where both are on the page", async () => {
  storeGrid([FIRST, CHOSEN], null);
  await show("/terminals");
  const finishFirst = await start(openHelpChat);
  const finishSecond = await start(skill);
  await finishFirst(STARTED_FIRST);
  await finishSecond(STARTED_SECOND);
  expect([STARTED_FIRST, STARTED_SECOND].map((id) => mayType.get(id))).toEqual([true, false]);
});

describe("when the screen changes by itself", () => {
  it("shows the chat though the office has picked a conversation meanwhile", async () => {
    storeGrid([FIRST, CHOSEN], null);
    let configure = (): void => undefined;
    configured = new Promise((resolve) => (configure = resolve));
    await show("/office");
    const finish = await start(openHelpChat);
    configure();
    await flushPromises();
    await finish();
    expect(onScreen()).toBe(STARTED_FIRST);
  });

  it("shows the chat though the page behind the enlarged cell has changed", async () => {
    storeGrid(sessionsOf(10), 0, 1);
    await show("/terminals");
    const finish = await start(openHelpChat);
    press();
    grid().vm.$emit("close", 9);
    await flushPromises();
    await finish();
    expect(onScreen()).toBe(STARTED_FIRST);
  });
});

it("shows the chat to a user who types on after the screen has changed by itself", async () => {
  await show("/terminals");
  const finish = await start(openHelpChat);
  grid().vm.$emit("toggle-expand", 1);
  await flushPromises();
  press("keydown");
  await finish();
  expect(onScreen()).toBe(STARTED_FIRST);
});

it.each([
  ["another room", "/rooms/a", "/rooms/b"],
  ["another query", "/github/board?repo=a", "/github/board?repo=b"],
])("leaves %s of the same screen", async (_what, from, to) => {
  await show("/terminals");
  await router.push(from);
  const finish = await start(openHelpChat);
  await go(to);
  await finish();
  expect(router.currentRoute.value.fullPath).toBe(to);
  expect(onScreen()).toBe(FIRST);
});

it("counts the browser's own back button as a choice", async () => {
  await show("/terminals");
  await router.push("/rooms/a");
  await router.push("/rooms/b");
  const finish = await start(openHelpChat);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await router.replace("/rooms/a");
  await finish();
  expect(router.currentRoute.value.fullPath).toBe("/rooms/a");
});

describe("a chat the grid finds without a cell before its answer has come", () => {
  const found = async (): Promise<void> => {
    // As this page asked for it: not to be shown by whoever finds it.
    unplaced = [{ id: STARTED_FIRST, agent: "claude", cwd: "/w", reveal: askedBody().reveal }];
    await push("sessions", { id: STARTED_FIRST, event: "created" });
    expect(cells().map((cell) => cell.session)).toContain(STARTED_FIRST);
  };

  it("is shown once it has, with its canvas", async () => {
    await show("/terminals");
    const finish = await start(collection);
    await found();
    expect(onScreen()).toBe(FIRST);
    await finish();
    expect(onScreen()).toBe(STARTED_FIRST);
    expect(canvases.map(({ uid }) => uid)).toEqual([grid().props("expandedUid")]);
    expect(canvases[0]?.wanted()).toBe(true);
    expect(cells()).toHaveLength(3);
  });

  it("takes the keyboard on the tiles only then", async () => {
    storeGrid([FIRST, CHOSEN], null);
    await show("/terminals");
    const finish = await start(openHelpChat);
    await found();
    expect(typedIn).toEqual([]);
    await finish();
    const cell = cells().find(({ session }) => session === STARTED_FIRST);
    expect(typedIn).toEqual([cellSlotKey(cell?.id ?? "")]);
  });

  it("is not shown over what was chosen", async () => {
    await show("/terminals");
    const finish = await start(collection);
    await found();
    await enlarge(1);
    await finish();
    expect(onScreen()).toBe(CHOSEN);
    expect(canvases).toEqual([]);
  });
});

it("leaves a conversation chosen while the card is put in the new chat's canvas", async () => {
  let seed = (): void => undefined;
  seeded = new Promise((resolve) => (seed = resolve));
  await show("/terminals");
  const finish = await start(collection);
  const finished = finish();
  await flushPromises();
  await enlarge(1);
  seed();
  await finished;
  expect(cells().map((cell) => cell.session)).toContain(STARTED_FIRST);
  expect(onScreen()).toBe(CHOSEN);
  expect(mayType.get(STARTED_FIRST)).toBe(false);
  expect(canvases).toEqual([]);
});

describe("a collections pane beside the enlarged cell", () => {
  const at = { feed: false, slug: "works", record: undefined as string | undefined };
  const surface: CollectionSurface = {
    projectId: null,
    nav: {
      routeSlug: () => at.slug,
      routeSelectedId: () => at.record,
      isFeedRoute: () => at.feed,
      setSelectedId: (record) => (at.record = record ?? undefined),
      gotoIndex: () => undefined,
      gotoDetail: () => undefined,
      navigateToRecord: () => undefined,
    },
  };
  beforeEach(() => {
    Object.assign(at, { feed: false, slug: "works", record: undefined });
    pushCollectionSurface(surface);
  });
  afterEach(() => popCollectionSurface(surface));

  it.each([
    ["collection", { slug: "other" }],
    ["feed", { feed: true }],
    ["record", { record: "r1" }],
  ])("stays when the user opens another %s in it", async (_what, opened) => {
    await show("/terminals");
    const finish = await start(openHelpChat);
    press();
    Object.assign(at, opened);
    await finish();
    expect(onScreen()).toBe(FIRST);
  });
});

it("counts a record that a custom view's frame reports, where the press is not heard", async () => {
  await show("/terminals");
  await router.push("/collections/works");
  const key = currentCollectionChatKey();
  const ui = makeCollectionUi(() => null);
  ui.setSelectedId("r1");
  const finish = await start(collection);
  ui.setSelectedId("r2");
  await finish();
  expect(onScreen()).toBe(FIRST);
  expect(collectionChatsFor(key).sessions.map((chat) => chat.id)).toEqual([STARTED_FIRST]);
});

describe("a canvas still waiting for a file to be saved", () => {
  const waiting = async (): Promise<void> => {
    storeGrid(sessionsOf(11), null, 1);
    await show("/terminals");
    await router.push("/github/board");
    const finish = await start(collection);
    await finish();
    expect(place()).toBe("terminals");
    expect(canvases[0]?.wanted()).toBe(true);
  };
  it.each([
    ["another cell is enlarged", () => enlarge(1)],
    ["another screen is opened", () => go("/github/board")],
    [
      "another page of tiles is turned to",
      async () => {
        press();
        wrapper.findComponent({ name: "GridPageTabs" }).vm.$emit("switch", 0);
        await flushPromises();
      },
    ],
  ])("is not opened once %s", async (_what, leave) => {
    await waiting();
    press();
    expect(canvases[0]?.wanted()).toBe(true);
    await leave();
    expect(canvases[0]?.wanted()).toBe(false);
  });

  it("is not opened once another cell is enlarged by itself", async () => {
    await waiting();
    grid().vm.$emit("toggle-expand", 1);
    await flushPromises();
    expect(canvases[0]?.wanted()).toBe(false);
  });
});

type Ui = ReturnType<typeof makeCollectionUi>;
describe.each([
  ["a collection's action", (ui: Ui) => ui.runCollectionAction("works", "tidy")],
  ["a record's action", (ui: Ui) => ui.runItemAction("works", "r1", "tidy")],
])("%s, whose prompt the host is asked for first", (_which, run) => {
  let project = "a";
  const act = async (leave: () => Promise<void>, prompt = "/works tidy up") => {
    project = "a";
    await show("/terminals");
    await router.push("/collections/works");
    const key = currentCollectionChatKey();
    const ui = makeCollectionUi(() => project);
    const acting = run(ui).then((result) => {
      if (result.ok && typeof result.data.prompt === "string") ui.startChat(result.data.prompt, "");
    });
    await leave();
    prompts[0]?.(prompt);
    await acting;
    await flushPromises();
    ready[0]?.(STARTED_FIRST);
    await flushPromises();
    return collectionChatsFor(key).sessions.map((chat) => chat.id);
  };

  it("is asked for from where it was pressed", async () => {
    const filed = await act(async () => {
      await go("/terminals");
      await enlarge(1);
    });
    expect(place()).toBe("terminals");
    expect(onScreen()).toBe(CHOSEN);
    expect(filed).toEqual([STARTED_FIRST]);
  });

  it("is of the project and the collection it was pressed in", async () => {
    await act(async () => {
      project = "b";
      await go("/collections/other");
    }, "In words of its own");
    expect(askedBody()).toMatchObject({ project: "a", collection: "works" });
  });

  it("has its card looked up in the project it was pressed in", async () => {
    await act(async () => {
      project = "b";
    });
    const lists = vi
      .mocked(fetch)
      .mock.calls.map(([url]) => String(url))
      .filter((url) => url.includes("/api/collections/list"));
    expect(lists).toEqual(["/api/collections/list?project=a"]);
  });

  it("shows its chat to a user who stays", async () => {
    expect(await act(async () => undefined)).toEqual([STARTED_FIRST]);
    expect(onScreen()).toBe(STARTED_FIRST);
  });
});

describe("a collection's pane", () => {
  const filed = (id: string) => ({ id, agent: "claude", draft: false }) as const;
  const inCollection = async (): Promise<string> => {
    await show("/terminals");
    await router.push("/collections/works");
    const key = currentCollectionChatKey();
    if (key === null) throw new Error("no collection on screen");
    [FIRST, CHOSEN].forEach((id) => holdCollectionChat(key, filed(id)));
    activateCollectionChat(key, FIRST);
    return key;
  };

  it("stays on the chat turned to while another is starting", async () => {
    const key = await inCollection();
    const finish = await start(collection);
    press();
    activateCollectionChat(key, CHOSEN);
    await finish();
    expect(onScreen()).toBe(FIRST);
    expect(canvases).toEqual([]);
    expect(collectionChatsFor(key).activeId).toBe(CHOSEN);
    expect(collectionChatsFor(key).sessions.map((chat) => chat.id)).toEqual([FIRST, CHOSEN, STARTED_FIRST]);
  });

  it("turns to the new chat otherwise", async () => {
    const key = await inCollection();
    const finish = await start(collection);
    await finish();
    expect(collectionChatsFor(key).activeId).toBe(STARTED_FIRST);
  });

  it("turns to the new chat when the one it was on has ended meanwhile", async () => {
    const key = await inCollection();
    const finish = await start(collection);
    forgetEndedChat(FIRST);
    expect(collectionChatsFor(key).activeId).toBe(CHOSEN);
    await finish();
    expect(collectionChatsFor(key).activeId).toBe(STARTED_FIRST);
  });

  it("stays on the chat it shows when the grid has no room for the new one", async () => {
    storeGrid(sessionsOf(MAX_TERMINALS), 0);
    const key = await inCollection();
    const finish = await start(collection);
    await finish();
    expect(collectionChatsFor(key).activeId).toBe(FIRST);
    expect(collectionChatsFor(key).sessions.map((chat) => chat.id)).toEqual([FIRST, CHOSEN]);
  });

  it("stays on its chat beside a record opened meanwhile", async () => {
    const key = await inCollection();
    const finish = await start(collection);
    press();
    browseSetSelectedId("r1");
    await finish();
    expect(collectionChatsFor(key).activeId).toBe(FIRST);
    expect(onScreen()).toBe(FIRST);
  });

  it("has the new chat waiting for a user who left it", async () => {
    const key = await inCollection();
    const finish = await start(collection);
    await go("/github/board");
    await finish();
    expect(collectionChatsFor(key).activeId).toBe(STARTED_FIRST);
  });

  it("has the chat turned to waiting for a user who left it after that", async () => {
    const key = await inCollection();
    const finish = await start(collection);
    press();
    activateCollectionChat(key, CHOSEN);
    await go("/github/board");
    await finish();
    expect(collectionChatsFor(key).activeId).toBe(CHOSEN);
  });

  it("keeps the grid behind it from the canvas once another chat is turned to", async () => {
    const key = await inCollection();
    const finish = await start(collection);
    await finish();
    press();
    expect(canvases[0]?.wanted()).toBe(true);
    activateCollectionChat(key, CHOSEN);
    expect(canvases[0]?.wanted()).toBe(false);
  });
});
