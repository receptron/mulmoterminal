// Sessions the full grid has no cell for: the real grid, router and bar with each start (#4289).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, watch } from "vue";
import { compile } from "tailwindcss";
import { createI18n } from "vue-i18n";
import { router } from "../../../src/router";
import { officeMode } from "../../../src/composables/officeMode";
import { startCollectionChat } from "../../../src/composables/useChatLauncher";
import { startIssueWork, type IssueStartOptions } from "../../../src/composables/useIssueStart";
import { enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { startMemoryTidy, startPromote, startRepeatPromote } from "../../../src/components/library/libraryPromoteStart";
import { skillsViewEn } from "../../../src/i18n/skillsView/en";
import type { LibraryConversation } from "../../../common/library";
import { agentSessionListUrl } from "../../../common/agentSessionList";
import { openingWithoutCell, openWithoutCell } from "../../../src/composables/openWithoutCell";
import { currentCollectionChatKey } from "../../../src/composables/useCollectionBrowse";
import { dismissWithoutCell } from "../../../src/composables/chatsWithoutCell";
import { MAX_TERMINALS } from "../../../src/components/gridTabs";
import { collectionChatsFor, dropCollectionChat } from "../../../src/composables/collectionChatSessions";
import { launchAgent } from "../../../src/composables/useChatLauncher";
import GridView from "../../../src/components/GridView.vue";
import NoCellBar from "../../../src/components/NoCellBar.vue";
import SkillEvalPanel from "../../../src/components/SkillEvalPanel.vue";

const { heard } = vi.hoisted(() => ({ heard: new Map<string, Set<(data: unknown) => void>>() }));
vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  const subscribe = (channel: string, hears: (data: unknown) => void) => {
    const all = heard.get(channel) ?? new Set();
    heard.set(channel, all.add(hears));
    return () => all.delete(hears);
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
/** Who has a session, where not nobody. Null: the server does not say. */
let occupancyKnown = Promise.resolve();
const occupancy = new Map<string, { attached: boolean; runningKey: string | null } | null>();
/** The conversations a directory lists. Null: the list cannot be read. */
let listed: string[] | null = [];
let listedHeld = false;
let listUrl = "";
/** What the server says has no cell yet. */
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
  if (url.includes("/api/dir-config")) return url.includes(encodeURIComponent("/z")) ? {} : { orderPriority: 1 };
  if (url.includes(listUrl)) return listed === null ? {} : { sessions: listed.map((id) => ({ id, title: "", mtime: 1, attached: listedHeld })) };
  return { sessions: [] };
};

interface Stored {
  expanded?: number | null;
  sessions?: string[];
  cwd?: string;
  sortMode?: string;
}
const show = async (path: string, { expanded = 0, sessions = [FIRST, CHOSEN], cwd = "/w", sortMode = "manual" }: Stored = {}): Promise<void> => {
  const cells = sessions.map((session, uid) => ({
    uid,
    id: `00000000-0000-4000-8000-${String(uid).padStart(12, "0")}`,
    session,
    cwd: uid > 0 && uid < 3 ? "/w" : cwd,
  }));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded, page: 0, sortMode }));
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
  occupancyKnown = Promise.resolve();
  listed = [];
  listedHeld = false;
  listUrl = agentSessionListUrl("claude", WORKTREE);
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

  it.each(["claude", "codex"] as const)("opens an ended %s one the server had found for the user to reopen", async (agent) => {
    listUrl = agentSessionListUrl(agent, WORKTREE);
    await showFull("/github");
    const finish = await start(() => issue());
    await finish({ outcome: "resumed", worktree: WORKTREE, agent });
    occupancy.set(STARTED, { attached: false, runningKey: null });
    listed = [STARTED];
    await closeFirst();
    await pressOpen();
    expect(cellOf(STARTED)).toMatchObject({ cwd: WORKTREE, opened: true });
    expect(said()).toBeNull();
  });

  it.each([
    ["left no conversation", [], ["1 session had already ended, so it was not opened."]],
    ["another window opened", [STARTED], ["1 session is already open in another window or tab."]],
    ["cannot be looked up", null, [ROOM, "1 session could not be checked, so it was not opened. Try again."]],
  ])("starts nothing for one found to reopen that ended since and %s", async (_what, rows, told) => {
    await showFull("/github");
    const finish = await start(() => issue());
    await finish({ outcome: "resumed", worktree: WORKTREE });
    occupancy.set(STARTED, { attached: false, runningKey: null });
    listed = rows;
    listedHeld = true;
    await closeFirst();
    await pressOpen();
    expect(cellOf(STARTED)).toBeUndefined();
    expect(lines()).toEqual(told);
  });

  it("does not take an answer about a dismissed one for the same session waiting anew", async () => {
    await showFull("/github");
    const resumed = { outcome: "resumed", worktree: WORKTREE };
    await (
      await start(() => issue())
    )(resumed);
    await closeFirst();
    let tell = (): void => {};
    occupancyKnown = new Promise((resolve) => (tell = resolve));
    occupancy.set(STARTED, { attached: true, runningKey: STARTED });
    await open().trigger("click");
    await bar.find("[data-testid=no-cell-dismiss]").trigger("click");
    const finishHelp = await start(() => startCollectionChat("/mulmoterminal-help"));
    await finishHelp(PROJECT_CHAT);
    await goTo("/github");
    await (
      await start(() => issue())
    )(resumed);
    expect(said()).toBe(FULL);
    tell();
    await vi.waitFor(() => expect(openingWithoutCell.value).toBe(false));
    await flushPromises();
    expect(lines()).toEqual([FULL]);
  });

  it("turns to the page a sorted grid has it on", async () => {
    await show("/github", { expanded: null, sessions: full, cwd: "/z", sortMode: "priority" });
    const finish = await start(() => startPromote(conversation, "skill"));
    await finish();
    await closeFirst();
    await pressOpen();
    expect(cellOf(STARTED)).toBeDefined();
  });

  it("keeps one the server does not answer for", async () => {
    await waitingWithRoom();
    occupancy.set(PROMOTED, null);
    await pressOpen();
    expect([PROMOTED, STARTED].map((id) => cellOf(id) !== undefined)).toEqual([false, true]);
    expect(lines()).toEqual([ROOM, "1 session could not be checked, so it was not opened. Try again."]);
  });

  it("asks no more to try again for one that got its cell since, but does for another", async () => {
    const again = "1 session could not be checked, so it was not opened. Try again.";
    await waitingWithRoom();
    [PROMOTED, STARTED].forEach((id) => occupancy.set(id, null));
    await pressOpen();
    await goTo("/github");
    await (
      await start(() => issue())
    )({ outcome: "resumed", worktree: WORKTREE });
    expect(cellOf(STARTED)).toBeDefined();
    expect(lines()).toEqual([ROOM, again]);
    unplaced = [{ id: PROMOTED, agent: "claude", cwd: "/w", reveal: false }];
    await goTo("/wiki");
    await goTo("/terminals");
    await vi.waitFor(() => expect(lines()).toEqual([]));
  });

  it("goes on with the conversation one had left when it was started again", async () => {
    await twoOverOneFree();
    await (
      await start(() => issue())
    )({ outcome: "resumed", worktree: WORKTREE });
    occupancy.set(STARTED, { attached: false, runningKey: null });
    listed = [STARTED];
    await closeFirst();
    await closeFirst();
    await pressOpen();
    expect(cellOf(STARTED)).toMatchObject({ cwd: WORKTREE, opened: true });
    expect(sessions().slice(-2)).toEqual([PROMOTED, STARTED]);
  });

  it("asks once however often it is told to open", async () => {
    await waitingWithRoom();
    let tell = (): void => {};
    occupancyKnown = new Promise((resolve) => (tell = resolve));
    await open().trigger("click");
    expect(open().element.disabled).toBe(true);
    void openWithoutCell();
    tell();
    await vi.waitFor(() => expect(openingWithoutCell.value).toBe(false));
    await flushPromises();
    const asked = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/api/sessions/occupancy"));
    expect(asked).toHaveLength(2);
  });

  it.each([
    ["sessions", { id: PROMOTED, event: "closed" }],
    ["cell-close", { sessionId: PROMOTED }],
  ])("opens none that ended while the server was asked, as told on %s", async (channel, data) => {
    await waitingWithRoom();
    let tell = (): void => {};
    occupancyKnown = new Promise((resolve) => (tell = resolve));
    await open().trigger("click");
    heard.get("sessions")?.forEach((hears) => hears({ id: STARTED, event: "stop" }));
    heard.get(channel)?.forEach((hears) => hears(data));
    tell();
    await vi.waitFor(() => expect(openingWithoutCell.value).toBe(false));
    await flushPromises();
    expect([PROMOTED, STARTED].map((id) => cellOf(id) !== undefined)).toEqual([false, true]);
    expect(lines()).toEqual([ROOM, "1 session could not be checked, so it was not opened. Try again."]);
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

  it.each([STARTED, null])("says nothing of one skill's draft under another (%s)", async (chatId) => {
    await show("/skills");
    const finish = await start(draftTasks);
    await panel?.setProps({ skill: { slug: "other", id: "other", description: "", overridesUser: false } });
    await flushPromises();
    await finish({ chatId });
    expect(panel?.find("[data-testid=skill-eval-notice]").exists()).toBe(false);
  });

  it("is a status told politely, and gone while a dialog is open", async () => {
    await showFull("/github");
    const finish = await start(() => issue());
    await finish();
    expect(bar.find("[role=status][aria-live=polite] [data-testid=no-cell]").exists()).toBe(true);
    const shown = bar.find("[data-testid=no-cell]");
    const css = (await compile("@tailwind utilities;")).build(shown.classes());
    const inDialog = /(body:has[^{]*)\{\s*display: none;/.exec(css)?.[1] ?? "nothing";
    document.body.append(shown.element.parentElement ?? shown.element);
    const isHidden = () => shown.element.matches(inDialog);
    expect(isHidden()).toBe(false);
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    expect(isHidden()).toBe(true);
    const covered = document.createElement("div");
    covered.toggleAttribute("inert", true);
    document.body.append(covered);
    covered.append(dialog);
    expect(isHidden()).toBe(false);
    covered.remove();
    expect(isHidden()).toBe(false);
  });

  it("points at the cell the draft did get", async () => {
    await show("/skills");
    const finish = await start(draftTasks);
    await finish();
    expect(panel?.find("[data-testid=skill-eval-notice]").text()).toContain("cell");
  });
});
