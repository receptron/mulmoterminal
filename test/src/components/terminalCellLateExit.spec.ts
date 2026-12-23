// The exit of a session's last run can reach a tab after another tab has opened the session again (#4221). Mounted with
// the real terminal over a fake socket: a request to end the session can leave by the socket or over HTTP.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { termState, keyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());
vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(termState, keyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

import TerminalCell from "../../../src/components/TerminalCell.vue";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { slotLive } from "../../../src/composables/useTerminalConnections";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const SESSION = "11111111-2222-4333-8444-555555555555";
const CELL_ID = "cell-late-exit";
const WORKTREE_CWD = "/home/me/proj/.claude/worktrees/proj-0123abcd/fix-thing";
const ENDED = { type: "exit", exitCode: 0, ended: true, lifetimeMs: 60_000, reattached: false };

const fetched = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
const askedToEnd = (): string[] => [
  ...fetched.mock.calls.map(([url]) => String(url)).filter((url) => url.endsWith("/terminate")),
  ...FakeWebSocket.instances.flatMap((ws) => ws.sent).filter((raw) => raw.includes('"terminate"')),
];

beforeEach(() => {
  fetched.mockClear();
  FakeWebSocket.instances.length = 0;
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

async function mountConnected(cwd = "/home/me/proj") {
  // Whether the slot was live at each `close`: the grid ends the session of a live one right there (GridView onClose).
  const liveAtClose: boolean[] = [];
  const w = mount(TerminalCell, {
    props: {
      uid: 7,
      cellId: CELL_ID,
      expanded: false,
      zoomed: false,
      initialSessionId: SESSION,
      initialCwd: cwd,
      defaultCwd: "/home/me/proj",
      presets: [],
      home: "/home/me",
      cancellable: false,
      openSessionIds: [],
      openCwds: [],
      onClose: () => liveAtClose.push(slotLive(cellSlotKey(CELL_ID))),
    },
    attachTo: document.body,
  });
  await flushPromises();
  const ws = FakeWebSocket.instances.at(-1);
  if (!ws) throw new Error("no socket created");
  ws.onopen?.();
  ws.onmessage?.({ data: JSON.stringify({ type: "session", id: SESSION, cwd }) });
  await flushPromises();
  expect(slotLive(cellSlotKey(CELL_ID))).toBe(true);
  return { w, ws, liveAtClose };
}

describe("a cell that hears its session ended", () => {
  it.each([
    { name: "on its own", cwd: undefined, exit: ENDED },
    { name: "on request, in a worktree", cwd: WORKTREE_CWD, exit: { ...ENDED, closedOnRequest: true } },
  ])("$name: goes, and does not ask for the session to end", async ({ cwd, exit }) => {
    const { w, ws, liveAtClose } = await mountConnected(cwd);
    ws.onmessage?.({ data: JSON.stringify(exit) });
    await flushPromises();
    expect(liveAtClose).toEqual([false]);
    expect(askedToEnd()).toEqual([]);
    w.unmount();
  });

  it("asks both ways when the user closes the cell", async () => {
    const { w, liveAtClose } = await mountConnected();
    w.vm.close();
    await flushPromises();
    expect(liveAtClose).toEqual([false]);
    expect(askedToEnd()).toEqual([`/api/session/${SESSION}/terminate`, JSON.stringify({ type: "terminate" })]);
    // Not a restart: what the session asked the user goes with it.
    const ended = fetched.mock.calls.find(([url]) => String(url).endsWith("/terminate"));
    expect(ended?.[1]?.body).toBe(JSON.stringify({ restarting: false }));
    w.unmount();
  });
});
