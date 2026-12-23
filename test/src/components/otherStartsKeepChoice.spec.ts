// A session started from an issue, the Library or a skill evaluation while the user goes elsewhere: the real grid and
// router with each start (#4281). The launcher's chats are in chatStartKeepsChoice.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, watch } from "vue";
import { createI18n } from "vue-i18n";
import { router } from "../../../src/router";
import { officeMode } from "../../../src/composables/officeMode";
import { startCollectionChat } from "../../../src/composables/useChatLauncher";
import { startIssueWork, useIssueStart, type IssueStartOptions } from "../../../src/composables/useIssueStart";
import { enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { startMemoryTidy, startPromote, startRepeatPromote } from "../../../src/components/library/libraryPromoteStart";
import { skillsViewEn } from "../../../src/i18n/skillsView/en";
import type { LibraryConversation } from "../../../common/library";
import { MAX_TERMINALS } from "../../../src/components/gridTabs";
import GridView from "../../../src/components/GridView.vue";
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

type Shown = { uid: number; id: string; session: string | null; cwd: string | null; opened?: boolean };
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array<Shown>, required: true }, expandedUid: { type: Number, default: null } },
  emits: ["toggle-expand"],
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

describe("a session the full grid has no cell for (#4289)", () => {
  const NO_ISSUE_CELL = "acme/web#7 is running, but the grid is full, so it has no terminal. Close one, then press Start on it again.";
  const NO_CELL = "The session is running, but the grid is full, so it has no terminal. Close one, then resume it from the Library.";
  const repeat = () => startRepeatPromote("r1", "rule");
  /** What the page says once the session is there, with `running` terminals open. */
  const saidWith = async (running: number, path: string, ask: () => Promise<unknown>, leaves: boolean): Promise<unknown> => {
    await show(path, { expanded: null, sessions: Array.from({ length: running }, (_, n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`) });
    let said: unknown;
    const finish = await start(() => ask().then((result) => (said = result)));
    if (leaves) await goTo("/wiki");
    await finish();
    expect(sessions().includes(STARTED)).toBe(running < MAX_TERMINALS);
    return said;
  };
  const issueSaid = (options?: IssueStartOptions) => async () => [await issue(options), useIssueStart().startError.value];
  const evalSaid = async () => {
    await draftTasks();
    await flushPromises();
  };

  describe.each([
    ["stays", false],
    ["leaves", true],
  ])("when the user %s", (_name, leaves) => {
    it.each([
      ["the GitHub list", "/github", issueSaid()],
      ["the board", "/github", issueSaid({ run: true, reveal: false })],
    ])("the start from %s counts as started, and says how to get to it", async (_from, path, ask) => {
      expect(await saidWith(MAX_TERMINALS, path, ask, leaves)).toEqual([true, NO_ISSUE_CELL]);
    });

    it.each([
      ["a promoted conversation", () => startPromote(conversation, "skill")],
      ["a tidy-up", () => startMemoryTidy("p")],
      ["a promoted instruction", repeat],
    ])("the Library says so of %s", async (_what, ask) => {
      expect(await saidWith(MAX_TERMINALS, "/library", ask, leaves)).toBe("libraryView.promote.noCell");
    });

    it("the skill evaluation says so instead of pointing at a cell", async () => {
      await saidWith(MAX_TERMINALS, "/skills", evalSaid, leaves);
      expect(panel?.find("[data-testid=skill-eval-notice]").text()).toBe(NO_CELL);
    });
  });

  it("says nothing of it while there is room for one more", async () => {
    expect(await saidWith(MAX_TERMINALS - 1, "/github", issueSaid(), false)).toEqual([true, null]);
    wrapper.unmount();
    expect(await saidWith(MAX_TERMINALS - 1, "/library", repeat, false)).toBeNull();
    wrapper.unmount();
    await saidWith(MAX_TERMINALS - 1, "/skills", evalSaid, false);
    expect(panel?.find("[data-testid=skill-eval-notice]").text()).toBe(skillsViewEn.skillsView.eval.draftStarted);
  });
});
