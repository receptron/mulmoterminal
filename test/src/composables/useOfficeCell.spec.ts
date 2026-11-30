import { afterEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, type EffectScope } from "vue";
import { setOfficeMode } from "../../../src/composables/officeMode";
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
const cell = (uid: number, cwd: string): Cell => ({ uid, session: `s${uid}`, cwd });

const scopes: EffectScope[] = [];

function setup(cells: Cell[], workspace: string | null = WORKSPACE) {
  const state = ref<GridState>({ cells, nextUid: cells.length + 1, page: 0, expanded: null, sortMode: "manual" });
  const dir = ref<string | null>(workspace);
  // In a scope that is stopped after the test: left running, each grid's watchers would answer
  // the next test's office mode and its reconnect too.
  const scope = effectScope();
  scopes.push(scope);
  scope.run(() => useOfficeCell(state, dir));
  return { state, dir };
}

afterEach(() => {
  setOfficeMode(false);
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
  it("reports the workspace's conversations, once each, and no other cell", async () => {
    const sent = reports();
    setOfficeMode(true);
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE)]);
    await nextTick();
    expect(sent).toEqual(["s2"]);
    state.value = { ...state.value, cells: [...state.value.cells, cell(3, WORKSPACE)] };
    await nextTick();
    expect(sent).toEqual(["s2", "s3"]);
  });

  it("reports a new conversation when it gets its session, not before", async () => {
    const sent = reports();
    setOfficeMode(true);
    const { state } = setup([{ uid: 1, session: null, cwd: WORKSPACE }]);
    await nextTick();
    expect(sent).toEqual([]);
    state.value = { ...state.value, cells: [{ uid: 1, session: "s-new", cwd: WORKSPACE }] };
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
      setOfficeMode(true);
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
    setOfficeMode(true);
    setup([cell(2, WORKSPACE)]);
    await nextTick();
    expect(sent).toEqual(["s2"]);
    reconnect();
    await nextTick();
    expect(sent).toEqual(["s2", "s2"]);
  });

  it("stops listening for the connection once office mode is left", async () => {
    setOfficeMode(true);
    setup([cell(2, WORKSPACE)]);
    expect(reconnects.size).toBeGreaterThan(0);
    const before = reconnects.size;
    setOfficeMode(false);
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
    setOfficeMode(true);
    const { state } = setup([cell(1, "/repo"), cell(2, WORKSPACE)]);
    expect(state.value.expanded).toBe(2);
  });

  it("starts one when the grid holds none", () => {
    setOfficeMode(true);
    const { state } = setup([cell(1, "/repo")]);
    expect(state.value.cells).toHaveLength(2);
    expect(state.value.expanded).toBe(2);
  });

  it("waits for the workspace directory, which arrives with the config", async () => {
    setOfficeMode(true);
    const { state, dir } = setup([cell(1, "/repo")], null);
    expect(state.value.cells).toHaveLength(1);
    dir.value = WORKSPACE;
    await nextTick();
    expect(state.value.expanded).toBe(2);
  });

  it("acts when the mode is entered after the grid came up", async () => {
    const { state } = setup([cell(1, WORKSPACE)]);
    setOfficeMode(true);
    await nextTick();
    expect(state.value.expanded).toBe(1);
  });

  // After the entry the grid is the user's: collapsing the cell must not be undone by a config reload.
  it("acts once per entry, and again after the mode was left and re-entered", async () => {
    setOfficeMode(true);
    const { state, dir } = setup([cell(1, WORKSPACE)]);
    state.value = { ...state.value, expanded: null };
    dir.value = "/elsewhere";
    await nextTick();
    dir.value = WORKSPACE;
    await nextTick();
    expect(state.value.expanded).toBeNull();
    setOfficeMode(false);
    await nextTick();
    setOfficeMode(true);
    await nextTick();
    expect(state.value.expanded).toBe(1);
  });
});
