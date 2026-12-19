// A remote cell can carry the session id of a cell on this machine (#4157). What this machine keeps
// by session — the chat's unsent text, whether an agent has started — must stay the local cell's.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import TerminalCell from "../../../src/components/TerminalCell.vue";
import { heldChatDraft, holdChatDraft, resetChatDrafts } from "../../../src/composables/chatDrafts";
import { startedBySession } from "../../../src/composables/openQuestion";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

vi.mock("../../../src/components/Terminal.vue", () => ({
  default: {
    name: "TerminalView",
    props: ["sessionId", "connectKey", "cwd", "hideHeader"],
    template: '<div class="stub-term"><slot name="header-actions" /></div>',
  },
}));

const SESSION = "77777777-7777-4777-8777-777777777777";
const UID = 9;

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: () => Promise.resolve({ ok: true, ended: true }) })),
  );
});
afterEach(() => {
  resetChatDrafts();
  startedBySession.clear();
  vi.unstubAllGlobals();
});

function mountRemoteCell(): VueWrapper {
  return mount(TerminalCell, {
    attachTo: document.body,
    props: {
      uid: UID,
      cellId: String(UID),
      expanded: true,
      zoomed: true,
      initialSessionId: SESSION,
      initialCwd: "/srv/p",
      defaultCwd: "/srv/p",
      remoteHost: "box",
      presets: [],
      home: "/home/me",
      cancellable: false,
      openSessionIds: [],
      openCwds: [],
    },
  });
}

describe("a remote cell carrying a local session's id", () => {
  it("leaves the local cell's unsent chat text when it closes", async () => {
    holdChatDraft(SESSION, "still writing this");
    const w = mountRemoteCell();
    await flushPromises();
    (w.vm as unknown as { close: () => Promise<void> }).close();
    await flushPromises();
    expect(heldChatDraft(SESSION)).toBe("still writing this");
    w.unmount();
  });

  it("marks only its own session as not started when its agent restarts", async () => {
    startedBySession.set(SESSION, true);
    const w = mountRemoteCell();
    await flushPromises();
    w.findComponent({ name: "CellChromeButtons" }).vm.$emit("restart-agent");
    await flushPromises();
    expect(startedBySession.get(SESSION)).toBe(true);
    expect(startedBySession.get(`box/${SESSION}`)).toBe(false);
    w.unmount();
  });
});
