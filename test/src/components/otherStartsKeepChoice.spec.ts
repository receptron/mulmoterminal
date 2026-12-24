// A session started from an issue, the Library or a skill evaluation while the user goes elsewhere: the real grid and
// router with each start (#4281). The launcher's chats are in chatStartKeepsChoice.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, watch } from "vue";
import { createI18n } from "vue-i18n";
import { router } from "../../../src/router";
import { officeMode } from "../../../src/composables/officeMode";
import { startCollectionChat } from "../../../src/composables/useChatLauncher";
import { startIssueWork, type IssueStartOptions } from "../../../src/composables/useIssueStart";
import { enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { startMemoryTidy, startPromote, startRepeatPromote } from "../../../src/components/library/libraryPromoteStart";
import { skillsViewEn } from "../../../src/i18n/skillsView/en";
import type { LibraryConversation } from "../../../common/library";
import { openingWithoutCell } from "../../../src/composables/openWithoutCell";
import { currentCollectionChatKey } from "../../../src/composables/useCollectionBrowse";
import { dismissWithoutCell } from "../../../src/composables/chatsWithoutCell";
import { MAX_TERMINALS } from "../../../src/components/gridTabs";
import { collectionChatsFor, dropCollectionChat } from "../../../src/composables/collectionChatSessions";
import { launchAgent } from "../../../src/composables/useChatLauncher";
import GridView from "../../../src/components/GridView.vue";
import NoCellBar from "../../../src/components/NoCellBar.vue";
import SkillEvalPanel from "../../../src/components/SkillEvalPanel.vue";

const { closes } = vi.hoisted(() => ({ closes: new Set<(data: unknown) => void>() }));
vi.mock("../../../src/composables/usePubSub", async () => {
  const { CELL_CLOSE_CHANNEL } = await import("../../../common/cellCloseChannel");
  const nothing = () => () => undefined;
  const subscribe = (channel: string, heard: (data: unknown) => void) => {
    if (channel === CELL_CLOSE_CHANNEL) closes.add(heard);
    return () => closes.delete(heard);
  };
  return { usePubSub: () => ({ subscribe, onReconnect: nothing, onConnect: nothing }) };
});

const FIRST = "11111111-1111-4111-8111-111111111111";
const CHOSEN = "22222222-2222-4222-8222-222222222222";
const STARTED = "88888888-8888-4888-8888-888888888888";
const HELP = "99999999-9999-4999-8999-999999999999";
const WORKTREE = "/w/web-7";
type Answer = Record<string, unknown>;
/** The server's answers to what was started, by the end of its address. */
const waiting = new Map<string, (answer: Answer) => void>();
const STARTS = ["/api/issues/start", "/promote", "/tidy", "/api/skill-evals/author", "spawnBackgroundChat"];
/** The sessions that came on screen, and whether a terminal in their cell may take the keyboard. */
const mayType = new Map<string, boolean>();
let wrapper: VueWrapper;
let panel: VueWrapper | null = null;
/** What the server says has no cell yet. */
/** Who has a session, where not nobody. Null: the server does not say. */
let occupancyKnown = Promise.resolve();
const occupancy = new Map<string, { attached: boolean; runningKey: string | null } | null>();
let unplaced: { id: string; agent: string; cwd: string; reveal: boolean }[] = [];

type Shown = { uid: number; id: string; session: string | null; cwd: string | null; opened?: boolean };
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array<Shown>, required: true }, expandedUid: { type: Number, default: null } },
  emits: ["toggle-expand", "close"],
  setup(props, { expose }) {
    expose({ openCanvasFor: () => undefined });
    const note = ({ uid, session }: Shown) => session && mayType.set(session, enlargedMayTakeFocus(uid));
    watch(
      () => props.cells,
      (cells, before) => cells.filter(({ uid }) => !before.some((cell) => cell.uid === uid)).forEach(note),
      { flush: "post" },
    );
    return () => h("div");
  },
});

const answerFor = async (url: string): Promise<unknown> => {
  const start = STARTS.find((end) => url.endsWith(end));
  if (start) return new Promise((resolve) => waiting.set(start, resolve));
  if (url.includes("/api/config")) return { cwd: "/w", home: "/w", cwdPresets: [], launchers: [] };
  if (url.includes("/api/skill-evals?"))
    return {
      skill: "weekly",
      dir: "/h",
      set: null,
      setHash: null,
      setError: null,
      skillHash: "h",
      editable: true,
      baseline: null,
      estimate: null,
      runs: [],
      activeRunId: null,
    };
  if (url.includes("/api/sessions/occupancy")) {
    const id = new URL(url, "http://localhost").searchParams.get("id") ?? "";
    await occupancyKnown;
    const held = occupancy.get(id);
    return held === null ? {} : { id, ...(held ?? { attached: false, runningKey: id }) };
  }
  if (url.includes("/api/sessions/unplaced")) return { sessions: unplaced };
  return { sessions: [] };
};

const show = async (path: string, { expanded = 0, sessions = [FIRST, CHOSEN] }: { expanded?: number | null; sessions?: string[] } = {}): Promise<void> => {
  const cells = sessions.map((session, uid) => ({ uid, id: `00000000-0000-4000-8000-${String(uid).padStart(12, "0")}`, session, cwd: "/w" }));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded, page: 0, sortMode: "manual" }));
  await router.push("/terminals");
  wrapper = mount(GridView, { global: { stubs: { TerminalGrid: Grid, AppToolbar: true, SettingsModal: true, OfficeDocumentTabs: true } } });
  await flushPromises();
  await router.push(path);
  await flushPromises();
};
const grid = () => wrapper.findComponent(Grid);
const sessions = () =>
  wrapper
    .findComponent({ name: "TerminalGrid" })
    .props("cells")
    .map(({ session }: Shown) => session);
const onScreen = () => (grid().props("cells") as Shown[]).find(({ uid }) => uid === grid().props("expandedUid"))?.session;
const place = () => router.currentRoute.value.name;
const press = () => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
const goTo = async (path: string): Promise<void> => {
  press();
  await router.push(path);
  await flushPromises();
};
/** Goes back to the terminals and enlarges another conversation. */
const choose = async (): Promise<void> => {
  await goTo("/terminals");
  press();
  grid().vm.$emit("toggle-expand", 1);
  await flushPromises();
};

/** Asks for a session, and gives what has the server answer. */
const start = async (ask: () => unknown): Promise<(answer?: Answer) => Promise<void>> => {
  waiting.clear();
  ask();
  await flushPromises();
  const [answer] = waiting.values();
  if (!answer) throw new Error("the server was asked for nothing");
  return async (more = {}) => {
    answer({ sessionId: STARTED, chatId: STARTED, outcome: "created", ...more });
    await flushPromises();
  };
};

const issue = (options?: IssueStartOptions) => startIssueWork("acme/web", 7, "/w/web", options);
const fromBoard = () => issue({ run: true, reveal: false });
const conversation: LibraryConversation = {
  ...{ id: "c1", agent: "claude", title: "", cwd: "/w", gitBranch: "main", prs: [], costUsd: null, linesAdded: null, linesRemoved: null },
  ...{ startedAt: 1, endedAt: 1, skills: [], hookErrors: 0, userTurns: 1, isSidechain: false, parentId: null, isTemporary: false, entrypoint: "cli" },
};
const draftTasks = async (): Promise<void> => {
  const source = { scope: "user" as const, plugin: "", dir: "/h", skills: [] };
  const skill = { slug: "weekly", id: "weekly", description: "", overridesUser: false };
  const i18n = createI18n({ legacy: false, locale: "en", messages: { en: skillsViewEn } });
  panel = mount(SkillEvalPanel, { props: { source, skill }, global: { plugins: [i18n] } });
  await flushPromises();
  await panel.find("[data-testid=skill-eval-draft]").trigger("click");
};

beforeEach(() => {
  localStorage.clear();
  mayType.clear();
  unplaced = [];
  occupancy.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(await answerFor(String(input))))),
  );
});
afterEach(async () => {
  panel?.unmount();
  panel = null;
  wrapper.unmount();
  vi.unstubAllGlobals();
  await router.push("/terminals");
  officeMode.value = false;
});

describe.each([
  ["an issue", "/github", () => issue()],
  ["a conversation to promote", "/library", () => startPromote(conversation, "skill")],
  ["a repeated instruction to promote", "/library", () => startRepeatPromote("ab12", "rule")],
  ["a memory to tidy", "/library", () => startMemoryTidy("proj")],
  ["a skill evaluation's draft", "/skills", draftTasks],
])("a session started from %s", (_what, from, ask) => {
  it("leaves the conversation chosen meanwhile on screen, and the keyboard with it", async () => {
    await show(from);
    const finish = await start(ask);
    await choose();
    await finish();
    expect(onScreen()).toBe(CHOSEN);
    expect(sessions()).toEqual([FIRST, CHOSEN, STARTED]);
    expect(mayType.get(STARTED)).toBe(false);
  });

  it("leaves the screen opened meanwhile, and the grid behind it", async () => {
    await show(from);
    const finish = await start(ask);
    await goTo("/rooms");
    await finish();
    expect(place()).toBe("rooms");
    expect(onScreen()).toBe(FIRST);
    expect(sessions()).toContain(STARTED);
  });

  it("is shown to a user who stays", async () => {
    await show(from);
    const finish = await start(ask);
    press();
    await finish();
    expect(place()).toBe("terminals");
    expect(onScreen()).toBe(STARTED);
    expect(mayType.get(STARTED)).toBe(true);
  });

  it("stays on screen when a chat asked for before it is ready", async () => {
    await show(from);
    const finishHelp = await start(() => startCollectionChat("/mulmoterminal-help"));
    const finish = await start(ask);
    await finish();
    await finishHelp({ jsonData: { chatId: HELP } });
    expect(onScreen()).toBe(STARTED);
    expect(sessions()).toContain(HELP);
  });
});

describe("an issue started from the board", () => {
  it("leaves a conversation chosen after the board was left", async () => {
    await show("/github/board");
    const finish = await start(fromBoard);
    await choose();
    await finish();
    expect(onScreen()).toBe(CHOSEN);
    expect(sessions()).toContain(STARTED);
    expect(mayType.get(STARTED)).toBe(false);
  });

  it("is enlarged behind the board for a user who stays there", async () => {
    await show("/github/board");
    const finish = await start(fromBoard);
    press();
    await finish();
    expect(place()).toBe("githubBoard");
    expect(onScreen()).toBe(STARTED);
  });

  it("does not count as shown: a chat asked for before it still comes on screen", async () => {
    await show("/github/board");
    const finishHelp = await start(() => startCollectionChat("/mulmoterminal-help"));
    const finish = await start(() => {
      press();
      return fromBoard();
    });
    await finish();
    await finishHelp({ jsonData: { chatId: HELP } });
    expect(place()).toBe("terminals");
    expect(onScreen()).toBe(HELP);
  });
});

describe("an issue whose session is there already", () => {
  const resumed = { outcome: "resumed", worktree: WORKTREE };

  it("gets its cell without being shown over the conversation chosen meanwhile", async () => {
    await show("/github");
    const finish = await start(issue);
    await choose();
    await finish(resumed);
    expect(onScreen()).toBe(CHOSEN);
    expect(sessions()).toEqual([FIRST, CHOSEN, STARTED]);
  });

  it("is opened again in the cell it has, without being shown", async () => {
    await show("/github", { sessions: [STARTED, CHOSEN] });
    const finish = await start(issue);
    await choose();
    await finish(resumed);
    expect(onScreen()).toBe(CHOSEN);
    expect(sessions()).toEqual([STARTED, CHOSEN]);
    expect(grid().props("cells")[0].uid).not.toBe(0);
    expect(mayType.get(STARTED)).toBe(false);
  });

  it("stays enlarged when its own cell is what the user chose", async () => {
    await show("/github", { sessions: [FIRST, STARTED] });
    const finish = await start(issue);
    await choose();
    await finish(resumed);
    expect(onScreen()).toBe(STARTED);
    expect(mayType.get(STARTED)).toBe(false);
  });

  describe("on tiles, off the page shown", () => {
    const page = Array.from({ length: 9 }, (_, n) => `0000000${n}-0000-4000-8000-000000000000`);
    const opened = async (stored: string[]) => {
      await show("/github", { expanded: null, sessions: stored });
      const finish = await start(issue);
      await goTo("/terminals");
      await finish(resumed);
      expect(sessions()).toEqual(page);
    };
    const turnPage = async () => {
      wrapper.findComponent({ name: "GridPageTabs" }).vm.$emit("switch", 1);
      await flushPromises();
    };

    const cells: [string, string[]][] = [
      ["a new cell", page],
      ["the cell it has", [...page, STARTED]],
    ];
    // Not as one being opened: its terminal starts later, and a close since then wins whether or not this page heard of it.
    it.each(cells)("waits in %s to go on with its session", async (_which, stored) => {
      await opened(stored);
      await turnPage();
      expect(grid().props("cells")).toEqual([expect.objectContaining({ session: STARTED, cwd: WORKTREE, opened: false, openedAt: expect.any(Number) })]);
    });

    it.each(cells)("goes from %s when it is closed elsewhere before that", async (_which, stored) => {
      await opened(stored);
      closes.forEach((heard) => heard({ sessionId: STARTED }));
      await turnPage();
      expect(sessions()).not.toContain(STARTED);
    });
  });

  it("is shown to a user who stays", async () => {
    await show("/github", { sessions: [CHOSEN, STARTED] });
    const finish = await start(issue);
    await finish(resumed);
    expect(place()).toBe("terminals");
    expect(onScreen()).toBe(STARTED);
  });
});

describe("sessions the full grid has no cell for (#4289)", () => {
  const PROMOTED = "77777777-7777-4777-8777-777777777777";
  const full = Array.from({ length: MAX_TERMINALS }, (_, n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`);
  let bar: VueWrapper;
  beforeEach(() => {
    bar = mount(NoCellBar);
  });
  afterEach(() => {
    bar.unmount();
    dismissWithoutCell();
  });
  const lines = () => bar.findAll("[data-testid=no-cell-line]").map((line) => line.text());
  const said = () => lines()[0] ?? null;
  const open = () => bar.find<HTMLButtonElement>("[data-testid=no-cell-open]");
  const pressOpen = async (): Promise<void> => {
    press();
    await open().trigger("click");
    await vi.waitFor(() => expect(openingWithoutCell.value).toBe(false));
    await flushPromises();
  };
  const showFull = (path: string, stored = full) => show(path, { expanded: null, sessions: stored });
  const closeFirst = async (): Promise<void> => {
    grid().vm.$emit("close", (grid().props("cells") as Shown[])[0]?.uid);
    await flushPromises();
  };
  const cellOf = (session: string) => (grid().props("cells") as Shown[]).find((cell) => cell.session === session);
  const FULL = "1 session was started, but the grid is full, so it has no terminal. Close a terminal, then open it here.";
  const ROOM = "1 session was started while the grid was full. There is room for it now.";
  const starts: [string, string, () => unknown, Answer][] = [
    ["an issue", "/github", () => issue(), { worktree: WORKTREE }],
    ["an issue on the board", "/github/board", fromBoard, { worktree: WORKTREE }],
    ["an issue whose session is there", "/github", () => issue(), { outcome: "resumed", worktree: WORKTREE }],
    ["a conversation to promote", "/library", () => startPromote(conversation, "skill"), {}],
    ["a repeated instruction to promote", "/library", () => startRepeatPromote("ab12", "rule"), {}],
    ["a memory to tidy", "/library", () => startMemoryTidy("proj"), {}],
    ["a skill evaluation's draft", "/skills", draftTasks, {}],
  ];

  describe.each(starts)("%s", (_what, path, ask, more) => {
    it("is said where the user is, and opened from there once there is room", async () => {
      await showFull(path);
      const from = router.currentRoute.value.fullPath;
      const finish = await start(ask);
      await finish(more);
      expect(router.currentRoute.value.fullPath).toBe(from);
      expect(said()).toBe(FULL);
      expect(open().element.disabled).toBe(true);
      await closeFirst();
      expect(said()).toBe(ROOM);
      await pressOpen();
      expect(place()).toBe("terminals");
      expect(cellOf(STARTED)).toBeDefined();
      expect(said()).toBeNull();
    });

    it("is said on the screen the user went to, and is still there on the way back", async () => {
      await showFull(path);
      const finish = await start(ask);
      await goTo("/wiki");
      await finish(more);
      expect(place()).toBe("wiki");
      expect(said()).toBe(FULL);
      await goTo(path);
      expect(said()).toBe(FULL);
    });

    it("has its cell, and nothing is said, when a terminal closes during the wait", async () => {
      await showFull(path);
      const finish = await start(ask);
      await closeFirst();
      await finish(more);
      expect(cellOf(STARTED)).toBeDefined();
      expect(said()).toBeNull();
    });
  });

  it("does not point at a cell the skill evaluation did not get", async () => {
    await showFull("/skills");
    const finish = await start(draftTasks);
    await finish();
    expect(panel?.find("[data-testid=skill-eval-notice]").exists()).toBe(false);
  });

  it("keeps a chat of the launcher too", async () => {
    await showFull("/github");
    const finish = await start(() => startCollectionChat("/mulmoterminal-help"));
    await finish({ jsonData: { chatId: HELP } });
    expect(said()).toBe(FULL);
  });

  const twoOverOneFree = async (): Promise<void> => {
    await showFull("/github", full.slice(1));
    const finishHelp = await start(() => startCollectionChat("/mulmoterminal-help"));
    const finishPromote = await start(() => startPromote(conversation, "skill"));
    const finish = await start(() => issue());
    await finishHelp({ jsonData: { chatId: HELP } });
    await finishPromote({ chatId: PROMOTED });
    await finish();
  };

  it("keeps the ones that found it filled up during the wait, and opens as many as there is room for", async () => {
    await twoOverOneFree();
    expect(sessions()).not.toContain(PROMOTED);
    expect(said()).toMatch(/^2 sessions were started, but the grid is full/);
    await goTo("/terminals");
    await closeFirst();
    await pressOpen();
    expect([cellOf(PROMOTED) !== undefined, cellOf(STARTED) !== undefined]).toEqual([true, false]);
    expect(said()).toBe(FULL);
  });

  it("opens them in the order the grid refused them, over several goes", async () => {
    await showFull("/github");
    const finishHelp = await start(() => startCollectionChat("/mulmoterminal-help"));
    const finishPromote = await start(() => startPromote(conversation, "skill"));
    const finish = await start(() => issue());
    await finishHelp({ jsonData: { chatId: HELP } });
    await finishPromote({ chatId: PROMOTED });
    await finish();
    await goTo("/terminals");
    const opened: string[] = [];
    while (said() !== null && opened.length < 3) {
      await closeFirst();
      await pressOpen();
      opened.push(...[HELP, PROMOTED, STARTED].filter((id) => cellOf(id) !== undefined && !opened.includes(id)));
    }
    expect(opened).toEqual([HELP, PROMOTED, STARTED]);
    expect(said()).toBeNull();
  });

  it("may be typed in once opened, though it was started behind the board", async () => {
    await show("/github/board", { sessions: full });
    const finish = await start(fromBoard);
    await finish({ worktree: WORKTREE });
    await closeFirst();
    await pressOpen();
    expect([place(), onScreen(), mayType.get(STARTED)]).toEqual(["terminals", STARTED, true]);
  });

  it("forgets one the grid took by itself", async () => {
    // Enlarged, which has every cell on screen: the grid puts this one on the last page.
    await show("/github", { sessions: full });
    const finish = await start(() => startCollectionChat("/mulmoterminal-help"));
    await finish({ jsonData: { chatId: HELP } });
    grid().vm.$emit("close", 1);
    await flushPromises();
    expect(said()).toBe(ROOM);
    unplaced = [{ id: HELP, agent: "claude", cwd: "/w", reveal: false }];
    await goTo("/terminals");
    await vi.waitFor(() => expect(cellOf(HELP)).toBeDefined());
    await flushPromises();
    expect(said()).toBeNull();
  });

  it("forgets one that got its cell another way, and all of them when dismissed", async () => {
    await twoOverOneFree();
    await closeFirst();
    await goTo("/github");
    const finish = await start(() => issue());
    await finish({ outcome: "resumed", worktree: WORKTREE });
    expect(cellOf(STARTED)).toBeDefined();
    expect(said()).toBe(FULL);
    await bar.find("[data-testid=no-cell-dismiss]").trigger("click");
    expect(said()).toBeNull();
  });

  const PROJECT_CHAT = { jsonData: { chatId: HELP } };
  const waitingWithRoom = async (): Promise<void> => {
    await twoOverOneFree();
    await closeFirst();
    await closeFirst();
  };

  it("opens several at once when there is room for them", async () => {
    await waitingWithRoom();
    await pressOpen();
    expect([PROMOTED, STARTED].map((id) => cellOf(id) !== undefined)).toEqual([true, true]);
    expect(said()).toBeNull();
  });

  it("leaves one that another window has, and says so", async () => {
    await waitingWithRoom();
    occupancy.set(PROMOTED, { attached: true, runningKey: PROMOTED });
    await pressOpen();
    expect([PROMOTED, STARTED].map((id) => cellOf(id) !== undefined)).toEqual([false, true]);
    expect(lines()).toEqual(["1 session is already open in another window or tab."]);
    expect(open().exists()).toBe(false);
  });

  it("starts nothing in the place of one that ended, and says so", async () => {
    await waitingWithRoom();
    occupancy.set(PROMOTED, { attached: false, runningKey: null });
    await pressOpen();
    expect([PROMOTED, STARTED].map((id) => cellOf(id) !== undefined)).toEqual([false, true]);
    expect(lines()).toEqual(["1 session had already ended, so it was not opened."]);
    await bar.find("[data-testid=no-cell-dismiss]").trigger("click");
    expect(lines()).toEqual([]);
  });

  it("opens an ended one the server had found for the user to reopen", async () => {
    await showFull("/github");
    const finish = await start(() => issue());
    await finish({ outcome: "resumed", worktree: WORKTREE });
    occupancy.set(STARTED, { attached: false, runningKey: null });
    await closeFirst();
    await pressOpen();
    expect(cellOf(STARTED)).toMatchObject({ cwd: WORKTREE, opened: true });
    expect(said()).toBeNull();
  });

  it("keeps one the server does not answer for", async () => {
    await waitingWithRoom();
    occupancy.set(PROMOTED, null);
    await pressOpen();
    expect([PROMOTED, STARTED].map((id) => cellOf(id) !== undefined)).toEqual([false, true]);
    expect(said()).toBe(ROOM);
  });

  it("opens none that were dismissed while the server was asked", async () => {
    await waitingWithRoom();
    await open().trigger("click");
    await bar.find("[data-testid=no-cell-dismiss]").trigger("click");
    await vi.waitFor(() => expect(openingWithoutCell.value).toBe(false));
    await flushPromises();
    expect([PROMOTED, STARTED].map((id) => cellOf(id) !== undefined)).toEqual([false, false]);
  });

  it("leaves the screen the user goes to while the server is asked", async () => {
    await waitingWithRoom();
    let tell = (): void => {};
    occupancyKnown = new Promise((resolve) => (tell = resolve));
    press();
    await open().trigger("click");
    await goTo("/wiki");
    expect(said()).not.toBeNull();
    tell();
    await vi.waitFor(() => expect(openingWithoutCell.value).toBe(false));
    await flushPromises();
    expect(place()).toBe("wiki");
    expect(said()).toBeNull();
  });

  it("opens it as the agent it runs", async () => {
    launchAgent.value = "codex";
    try {
      await showFull("/github");
      const finish = await start(() => startCollectionChat("/mulmoterminal-help"));
      await finish(PROJECT_CHAT);
      await closeFirst();
      await pressOpen();
      expect(cellOf(HELP)).toMatchObject({ agent: "codex" });
    } finally {
      launchAgent.value = "claude";
    }
  });

  it.each([
    ["opened", false],
    ["taken by the grid itself", true],
  ])("lists a chat with its collection once it is %s", async (_how, swept) => {
    await show("/collections/tasks", { sessions: full });
    const [key] = [currentCollectionChatKey()];
    expect(key).not.toBeNull();
    const finish = await start(() => startCollectionChat("/tasks add"));
    await finish(PROJECT_CHAT);
    const filed = () => collectionChatsFor(key).sessions.map(({ id }) => id);
    expect(filed()).not.toContain(HELP);
    grid().vm.$emit("close", 1);
    await flushPromises();
    if (swept) {
      unplaced = [{ id: HELP, agent: "claude", cwd: "/w", reveal: false }];
      await goTo("/terminals");
      await vi.waitFor(() => expect(filed()).toContain(HELP));
    } else await pressOpen();
    expect(filed()).toContain(HELP);
    if (key) dropCollectionChat(key, HELP);
  });

  it("says nothing of one skill's draft under another", async () => {
    await show("/skills");
    const finish = await start(draftTasks);
    await panel?.setProps({ skill: { slug: "other", id: "other", description: "", overridesUser: false } });
    await flushPromises();
    await finish();
    expect(panel?.find("[data-testid=skill-eval-notice]").exists()).toBe(false);
  });

  it("points at the cell the draft did get", async () => {
    await show("/skills");
    const finish = await start(draftTasks);
    await finish();
    expect(panel?.find("[data-testid=skill-eval-notice]").text()).toContain("cell");
  });
});
