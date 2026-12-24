import { afterEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, type EffectScope } from "vue";
import { gridShownAtChoice, officeMode } from "../../../src/composables/officeMode";
import { useOfficeCell } from "../../../src/composables/useOfficeCell";
import type { Cell, GridState } from "../../../src/components/gridTabs";

// The socket is not opened here; `reconnect()` stands for it coming back.
const reconnects = vi.hoisted(() => new Set<() => void>());
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    onReconnect: (callback: () => void) => {
      reconnects.add(callback);
      return () => reconnects.delete(callback);
    },
  }),
}));
const reconnect = (): void => reconnects.forEach((callback) => callback());

const WORKSPACE = "/home/me/mulmoclaude";
const cell = (uid: number, cwd: string): Cell => ({ uid, id: `test-cell-${uid}`, session: `s${uid}`, cwd });

const scopes: EffectScope[] = [];

function setup(cells: Cell[], workspace: string | null = WORKSPACE, onChat?: () => boolean) {
  const state = ref<GridState>({ cells, nextUid: cells.length + 1, page: 0, expanded: null, sortMode: "manual" });
  const dir = ref<string | null>(workspace);
  // In a scope that is stopped after the test: left running, each grid's watchers would answer
  // the next test's office mode and its reconnect too.
  const scope = effectScope();
  scopes.push(scope);
  const closeInGrid = scope.run(() => useOfficeCell(state, dir, () => undefined, onChat));
  const close = (uid: number): void => {
    const order = state.value.cells.map((each) => each.uid);
    closeInGrid?.(uid, order, () => undefined);
  };
  const closeEnlarged = (): void => {
    if (state.value.expanded !== null) close(state.value.expanded);
  };
  return { state, dir, close, closeEnlarged };
}

afterEach(async () => {
  // Left while the grids are still watching, so the view each one held for the grid is let go.
  officeMode.value = false;
  await nextTick();
  localStorage.clear();
  vi.unstubAllGlobals();
  scopes.splice(0).forEach((scope) => scope.stop());
  reconnects.clear();
});

/** The session ids the server was told are shown in office mode. */
function reports(): string[] {
  const sent: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)).sessionId);
      return new Response("{}", { status: 200 });
    }),
  );
  return sent;
}

describe("telling the server which sessions are office conversations", () => {
  it("reports the conversation on screen, once, and no cell that was never shown", async () => {
    const sent = reports();
    officeMode.value = true;
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE), cell(3, WORKSPACE)]);
    await nextTick();
    expect(sent).toEqual(["s2"]);
    state.value = { ...state.value, expanded: 3 };
    await nextTick();
    state.value = { ...state.value, expanded: 2 };
    await nextTick();
    expect(sent).toEqual(["s2", "s3"]);
  });

  // The grid had a workspace conversation enlarged: it is a terminal someone works in, and the
  // office shows the one it showed last instead.
  it("does not report the conversation the grid had enlarged when the office is entered", async () => {
    const sent = reports();
    const { state } = setup([cell(1, WORKSPACE), cell(2, WORKSPACE)]);
    state.value = { ...state.value, expanded: 2 };
    officeMode.value = true;
    await nextTick();
    expect(state.value.expanded).toBe(1);
    expect(sent).toEqual(["s1"]);
  });

  it("reports a new conversation when it gets its session, not before", async () => {
    const sent = reports();
    officeMode.value = true;
    const { state } = setup([{ uid: 1, id: "test-cell-1", session: null, cwd: WORKSPACE, autoStart: true }]);
    await nextTick();
    expect(sent).toEqual([]);
    state.value = { ...state.value, cells: [{ uid: 1, id: "test-cell-1", session: "s-new", cwd: WORKSPACE }] };
    await nextTick();
    expect(sent).toEqual(["s-new"]);
  });

  // The list of sessions does not change again by itself, so a lost report has to be sent again.
  it("sends a report that did not arrive again, while the session is still shown", async () => {
    vi.useFakeTimers();
    try {
      let answers = 0;
      const sent: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
          sent.push(JSON.parse(String(init?.body)).sessionId);
          answers += 1;
          return new Response("{}", { status: answers === 1 ? 500 : 200 });
        }),
      );
      officeMode.value = true;
      setup([cell(2, WORKSPACE)]);
      await vi.advanceTimersByTimeAsync(0);
      expect(sent).toEqual(["s2"]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent).toEqual(["s2", "s2"]);
      await vi.advanceTimersByTimeAsync(20000);
      expect(sent).toEqual(["s2", "s2"]);
    } finally {
      vi.useRealTimers();
    }
  });

  // A restarted server has forgotten every report, and the browser's own record said "sent".
  it("reports every shown session again when the connection to the server comes back", async () => {
    const sent = reports();
    officeMode.value = true;
    setup([cell(2, WORKSPACE)]);
    await nextTick();
    expect(sent).toEqual(["s2"]);
    reconnect();
    await nextTick();
    expect(sent).toEqual(["s2", "s2"]);
  });

  it("stops listening for the connection once office mode is left", async () => {
    officeMode.value = true;
    setup([cell(2, WORKSPACE)]);
    expect(reconnects.size).toBeGreaterThan(0);
    const before = reconnects.size;
    officeMode.value = false;
    await nextTick();
    expect(reconnects.size).toBe(before - 1);
  });

  it("reports nothing outside office mode", async () => {
    const sent = reports();
    setup([cell(1, WORKSPACE)]);
    await nextTick();
    expect(sent).toEqual([]);
  });
});

describe("useOfficeCell", () => {
  it("leaves the grid alone outside office mode", () => {
    const { state } = setup([cell(1, WORKSPACE)]);
    expect(state.value.expanded).toBeNull();
  });

  it("enlarges the workspace's Claude cell on coming up in office mode", () => {
    officeMode.value = true;
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE)]);
    expect(state.value.expanded).toBe(2);
  });

  it("starts one when the grid holds none", () => {
    officeMode.value = true;
    const { state } = setup([cell(1, "/repo")]);
    expect(state.value.cells).toHaveLength(2);
    expect(state.value.expanded).toBe(2);
  });

  it("waits for the workspace directory, which arrives with the config", async () => {
    officeMode.value = true;
    const { state, dir } = setup([cell(1, "/repo")], null);
    expect(state.value.cells).toHaveLength(1);
    dir.value = WORKSPACE;
    await nextTick();
    expect(state.value.expanded).toBe(2);
  });

  it("acts when the mode is entered after the grid came up", async () => {
    const { state } = setup([cell(1, WORKSPACE)]);
    officeMode.value = true;
    await nextTick();
    expect(state.value.expanded).toBe(1);
  });

  // After the entry the grid is the user's: collapsing the cell must not be undone by a config reload.
  it("acts once per entry, and again after the mode was left and re-entered", async () => {
    officeMode.value = true;
    const { state, dir } = setup([cell(1, WORKSPACE)]);
    state.value = { ...state.value, expanded: null };
    dir.value = "/elsewhere";
    await nextTick();
    dir.value = WORKSPACE;
    await nextTick();
    expect(state.value.expanded).toBeNull();
    officeMode.value = false;
    await nextTick();
    officeMode.value = true;
    await nextTick();
    expect(state.value.expanded).toBe(1);
  });

  it("gives the grid back what it had enlarged, and its page, when the office is left", async () => {
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE)]);
    state.value = { ...state.value, expanded: 1, page: 0 };
    officeMode.value = true;
    await nextTick();
    expect(state.value.expanded).toBe(2);
    officeMode.value = false;
    await nextTick();
    expect(state.value.expanded).toBe(1);
  });

  // A terminal picked from the palette, or just opened, while the office is on screen.
  it("leaves the grid where a picked terminal put it, rather than where it was before the office", async () => {
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE), cell(3, "/other")]);
    state.value = { ...state.value, expanded: 1 };
    officeMode.value = true;
    await nextTick();
    gridShownAtChoice();
    state.value = { ...state.value, expanded: 3 };
    officeMode.value = false;
    await nextTick();
    expect(state.value.expanded).toBe(3);
    // Only that once: the next visit gives the grid back the view it had.
    officeMode.value = true;
    await nextTick();
    officeMode.value = false;
    await nextTick();
    expect(state.value.expanded).toBe(3);
  });

  it("comes back to the conversation it showed last, not the first in the grid", async () => {
    localStorage.setItem("office_shown_v1", "s3");
    officeMode.value = true;
    const { state } = setup([cell(2, WORKSPACE), cell(3, WORKSPACE)]);
    await nextTick();
    expect(state.value.expanded).toBe(3);
  });

  it("does not enlarge a terminal the grid had enlarged when no conversation can be shown", async () => {
    localStorage.setItem("office_shown_v1", "s1");
    officeMode.value = true;
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE)]);
    await nextTick();
    expect(state.value.expanded).toBe(2);
  });
});

// The office is entered at its documents (the switch at the toolbar's left end goes there).
describe("entering the office away from its chat", () => {
  it("starts no conversation until the chat is the place on screen", async () => {
    const chat = ref(false);
    const { state } = setup([cell(1, "/repo")], WORKSPACE, () => chat.value);
    state.value = { ...state.value, expanded: 1 };
    officeMode.value = true;
    await nextTick();
    expect(state.value.cells).toHaveLength(1);
    expect(state.value.expanded).toBeNull();
    chat.value = true;
    await nextTick();
    expect(state.value.cells).toHaveLength(2);
    expect(state.value.cells[1]).toMatchObject({ cwd: WORKSPACE, autoStart: true });
    expect(state.value.expanded).toBe(state.value.cells[1]?.uid);
  });

  it("enlarges the conversation the grid holds at once, chat or not", async () => {
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE)], WORKSPACE, () => false);
    officeMode.value = true;
    await nextTick();
    expect(state.value.cells).toHaveLength(2);
    expect(state.value.expanded).toBe(2);
  });

  it("keeps a conversation started from the documents, and starts no second one beside it", async () => {
    const chat = ref(false);
    const { state } = setup([cell(1, "/repo")], WORKSPACE, () => chat.value);
    officeMode.value = true;
    await nextTick();
    // A document is opened: its conversation is placed and enlarged, then the chat is shown.
    state.value = { ...state.value, cells: [...state.value.cells, cell(2, WORKSPACE), cell(3, WORKSPACE)], nextUid: 4, expanded: 3 };
    chat.value = true;
    await nextTick();
    expect(state.value.cells).toHaveLength(3);
    expect(state.value.expanded).toBe(3);
  });

  // The list offers a custom agent's conversation in the workspace, which the office would not
  // have picked by itself. Chosen, it is the one shown: no default conversation is started over it.
  it("keeps a chosen conversation the office would not have picked by itself", async () => {
    const chat = ref(false);
    const custom: Cell = { ...cell(2, WORKSPACE), customAgent: "local" };
    const { state } = setup([cell(1, "/repo"), custom], WORKSPACE, () => chat.value);
    officeMode.value = true;
    await nextTick();
    expect(state.value.expanded).toBeNull();
    state.value = { ...state.value, expanded: 2 };
    chat.value = true;
    await nextTick();
    expect(state.value.cells).toHaveLength(2);
    expect(state.value.expanded).toBe(2);
  });

  it("reports a conversation enlarged behind the documents only once the chat is shown", async () => {
    const sent = reports();
    const chat = ref(false);
    setup([cell(1, "/repo"), cell(2, WORKSPACE)], WORKSPACE, () => chat.value);
    officeMode.value = true;
    await nextTick();
    expect(sent).toEqual([]);
    chat.value = true;
    await nextTick();
    expect(sent).toEqual(["s2"]);
  });

  it("gives the grid its view back when the office is left before any chat was shown", async () => {
    const { state } = setup([cell(1, "/repo")], WORKSPACE, () => false);
    state.value = { ...state.value, expanded: 1 };
    officeMode.value = true;
    await nextTick();
    officeMode.value = false;
    await nextTick();
    expect(state.value.cells).toHaveLength(1);
    expect(state.value.expanded).toBe(1);
  });
});

describe("closing the conversation the office shows", () => {
  it("shows a conversation that is left, not the terminal beside the closed one", async () => {
    officeMode.value = true;
    const { state, closeEnlarged } = setup([cell(1, WORKSPACE), cell(2, "/repo"), cell(3, WORKSPACE)]);
    await nextTick();
    expect(state.value.expanded).toBe(1);
    closeEnlarged();
    expect(state.value.expanded).toBe(3);
    expect(state.value.cells).toHaveLength(2);
  });

  it("starts a conversation when none is left and the chat is on screen", async () => {
    officeMode.value = true;
    const { state, closeEnlarged } = setup([cell(1, WORKSPACE), cell(2, "/repo")]);
    await nextTick();
    closeEnlarged();
    const shown = state.value.cells.find(({ uid }) => uid === state.value.expanded);
    expect(shown).toMatchObject({ cwd: WORKSPACE, autoStart: true, session: null });
    expect(state.value.cells).toHaveLength(2);
  });

  it("reports the conversation that takes its place, and a new one once it has its session", async () => {
    const sent = reports();
    officeMode.value = true;
    const { state, closeEnlarged } = setup([cell(1, WORKSPACE), cell(2, "/repo"), cell(3, WORKSPACE)]);
    await nextTick();
    closeEnlarged();
    await nextTick();
    expect(sent).toEqual(["s1", "s3"]);
    closeEnlarged();
    await nextTick();
    const started = state.value.expanded;
    state.value = { ...state.value, cells: state.value.cells.map((each) => (each.uid === started ? { ...each, session: "s-new" } : each)) };
    await nextTick();
    expect(sent).toEqual(["s1", "s3", "s-new"]);
  });

  it("starts none behind the documents, and one when the chat is shown", async () => {
    officeMode.value = true;
    const chat = ref(false);
    const { state, closeEnlarged } = setup([cell(1, WORKSPACE), cell(2, "/repo")], WORKSPACE, () => chat.value);
    await nextTick();
    closeEnlarged();
    await nextTick();
    expect(state.value.expanded).toBeNull();
    expect(state.value.cells.map(({ uid }) => uid)).toEqual([2]);
    chat.value = true;
    await nextTick();
    expect(state.value.cells.find(({ uid }) => uid === state.value.expanded)).toMatchObject({ cwd: WORKSPACE, autoStart: true });
  });

  it("chooses again when the one opened behind the documents closes before the chat is shown", async () => {
    officeMode.value = true;
    const chat = ref(false);
    const { state, closeEnlarged } = setup([cell(1, "/repo"), cell(2, WORKSPACE)], WORKSPACE, () => chat.value);
    await nextTick();
    closeEnlarged();
    await nextTick();
    state.value = { ...state.value, cells: [...state.value.cells, cell(3, WORKSPACE)], nextUid: 4, expanded: 3 };
    await nextTick();
    closeEnlarged();
    expect(state.value.expanded).toBeNull();
    chat.value = true;
    await nextTick();
    expect(state.value.cells.find(({ uid }) => uid === state.value.expanded)).toMatchObject({ cwd: WORKSPACE, autoStart: true });
  });

  it("keeps the conversation on screen when another cell closes", async () => {
    officeMode.value = true;
    const { state, close } = setup([cell(1, WORKSPACE), cell(2, "/repo"), cell(3, WORKSPACE)]);
    await nextTick();
    state.value = { ...state.value, expanded: 3 };
    close(2);
    expect(state.value.expanded).toBe(3);
  });

  it("leaves the grid to enlarge the cell beside it outside the office", async () => {
    const { state, closeEnlarged } = setup([cell(1, WORKSPACE), cell(2, "/repo"), cell(3, WORKSPACE)]);
    state.value = { ...state.value, expanded: 1 };
    await nextTick();
    closeEnlarged();
    expect(state.value.expanded).toBe(2);
  });
});
