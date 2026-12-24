import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { router } from "../../../src/router";
import { CELL_CLOSE_CHANNEL } from "../../../common/cellCloseChannel";

// An unplaced-session sweep answers with the sessions marked when its fetch was sent. A session the
// server closes before that answer is handled (another tab adopted and closed it) must not be placed
// from it: placed, its cell connects and the server resumes the conversation that was closed (#4111).
const pubsub = vi.hoisted(() => {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  return {
    handlers,
    push(channel: string, data: unknown) {
      handlers.get(channel)?.forEach((cb) => cb(data));
    },
  };
});
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, cb: (data: unknown) => void) => {
      const set = pubsub.handlers.get(channel) ?? new Set();
      set.add(cb);
      pubsub.handlers.set(channel, set);
      return () => set.delete(cb);
    },
    onReconnect: () => () => {},
    onConnect: () => () => {},
  }),
}));

const CLOSED = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const row = (id: string) => ({ id, agent: "claude", cwd: "/w" });

let unplaced: Array<Record<string, unknown>> = [];
// Each sweep's answer waits until the test lets it go, so a notice can arrive while it is out.
let heldAnswers: Array<() => void> = [];
const answerSweep = async (): Promise<void> => {
  heldAnswers.shift()?.();
  await flushPromises();
};
beforeEach(async () => {
  await router.push("/terminals");
  await flushPromises();
  localStorage.clear();
  unplaced = [];
  heldAnswers = [];
  globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
    if (!String(url).includes("/api/sessions/unplaced")) {
      return new Response(JSON.stringify({ cwd: "/w", home: "/w", cwdPresets: [], launchers: [] }), { status: 200 });
    }
    const body = JSON.stringify({ sessions: unplaced });
    await new Promise<void>((resolve) => heldAnswers.push(resolve));
    return new Response(body, { status: 200 });
  });
});

const GridView = (await import("../../../src/components/GridView.vue")).default;
const CellsStub = { name: "TerminalGrid", props: ["cells"], template: "<div />" };

const mountGrid = async () => {
  const w = mount(GridView, { global: { stubs: { TerminalGrid: CellsStub, AppToolbar: true, SettingsModal: true } } });
  await flushPromises();
  await answerSweep(); // the mount's own sweep, with nothing marked
  return w;
};
const sessionsShown = (w: Awaited<ReturnType<typeof mountGrid>>): unknown[] =>
  w
    .findComponent(CellsStub)
    .props("cells")
    .map((cell: { session: string | null }) => cell.session)
    .filter(Boolean);
const startSweep = async (): Promise<void> => {
  pubsub.push("sessions", { id: CLOSED, working: false, event: "created" });
  await flushPromises();
};

describe("an unplaced-session sweep and a close it did not see (#4111)", () => {
  it("does not place a session the server closed while its answer was on the way", async () => {
    const w = await mountGrid();
    unplaced = [row(CLOSED), row(OTHER)];
    await startSweep();
    pubsub.push(CELL_CLOSE_CHANNEL, { sessionId: CLOSED });
    await answerSweep();
    expect(sessionsShown(w)).toEqual([OTHER]);
  });

  it("does not place the session of a link that the server closed meanwhile", async () => {
    const w = await mountGrid();
    unplaced = [row(CLOSED)];
    await router.push(`/terminals?session=${CLOSED}`);
    await flushPromises();
    pubsub.push(CELL_CLOSE_CHANNEL, { sessionId: CLOSED });
    await answerSweep();
    expect(sessionsShown(w)).toEqual([]);
  });

  it("does not place it when another link was followed before the close", async () => {
    const w = await mountGrid();
    unplaced = [row(CLOSED), row(OTHER)];
    await router.push(`/terminals?session=${CLOSED}`);
    await router.push(`/terminals?session=${OTHER}`);
    await flushPromises();
    pubsub.push(CELL_CLOSE_CHANNEL, { sessionId: CLOSED });
    await answerSweep();
    await answerSweep();
    expect(sessionsShown(w)).toEqual([OTHER]);
  });

  it("places a session started just after a link was followed, when an older sweep was still out", async () => {
    const w = await mountGrid();
    await startSweep();
    await router.push("/terminals?host=nowhere");
    await flushPromises();
    unplaced = [row(OTHER)];
    await startSweep();
    await answerSweep();
    await answerSweep();
    expect(sessionsShown(w)).toEqual([OTHER]);
  });

  it("places a session closed before the sweep was sent, which a later mark offers again", async () => {
    const w = await mountGrid();
    pubsub.push(CELL_CLOSE_CHANNEL, { sessionId: CLOSED });
    unplaced = [row(CLOSED)];
    await startSweep();
    await answerSweep();
    expect(sessionsShown(w)).toEqual([CLOSED]);
  });

  it("forgets the close once its sweep is done", async () => {
    const w = await mountGrid();
    unplaced = [];
    await startSweep();
    pubsub.push(CELL_CLOSE_CHANNEL, { sessionId: CLOSED });
    await answerSweep();
    unplaced = [row(CLOSED)];
    await startSweep();
    await answerSweep();
    expect(sessionsShown(w)).toEqual([CLOSED]);
  });
});
