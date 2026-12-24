// The reply of a finished turn is marked read once the enlarged chat has shown it, also when the turn ended while the
// server was down (#4230). A session the user marked unread by hand keeps its mark.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import ChatView from "../../../src/components/ChatView.vue";
import TerminalCell from "../../../src/components/TerminalCell.vue";
import { router } from "../../../src/router";
import { sendAttention } from "../../../src/composables/useTerminalConnections";
import { MARKED_UNREAD_EVENT } from "../../../common/markedUnread";
import { ENDED_WHILE_DOWN_EVENT } from "../../../common/endedWhileDown";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/composables/useTerminalConnections", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/composables/useTerminalConnections")>()),
  sendAttention: vi.fn(),
}));
vi.mock("../../../src/components/Terminal.vue", () => ({
  default: { name: "TerminalView", props: ["sessionId", "connectKey", "cwd", "hideHeader"], template: "<div />" },
}));

const SESSION = "55555555-5555-5555-5555-555555555555";
const CHAT_MODE_KEY = "mt-cell-chat-7";

beforeEach(async () => {
  localStorage.setItem(CHAT_MODE_KEY, SESSION);
  vi.mocked(sendAttention).mockReset();
  await router.push("/");
});
afterEach(() => {
  localStorage.removeItem(CHAT_MODE_KEY);
  vi.unstubAllGlobals();
});

async function cellWithUnreadReply(event: string, expanded: boolean) {
  const answer = { working: false, waiting: true, event, lastPrompt: null, question: null, view: { status: "ok", turns: [], truncated: false }, older: null };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => answer })),
  );
  const w = mount(TerminalCell, {
    props: {
      ...{ uid: 7, cellId: "7", expanded, zoomed: expanded, initialSessionId: SESSION, initialCwd: null, defaultCwd: "/home/me/my-project" },
      ...{ presets: [], home: "/home/me", cancellable: false, openSessionIds: [], openCwds: [] },
    },
  });
  await flushPromises();
  vi.mocked(sendAttention).mockReset();
  w.getComponent(ChatView).vm.$emit("displayed");
  return w;
}

describe("a reply the chat has shown", () => {
  it.each([
    ["Stop", true, 1],
    [ENDED_WHILE_DOWN_EVENT, true, 1],
    [MARKED_UNREAD_EVENT, true, 0],
    ["Stop", false, 0],
    [ENDED_WHILE_DOWN_EVENT, false, 0],
  ])("after %s, enlarged %s, is marked read %i times", async (event, expanded, times) => {
    const w = await cellWithUnreadReply(event, expanded);
    expect(vi.mocked(sendAttention).mock.calls.map(([, waiting]) => waiting)).toEqual(Array(times).fill(false));
    w.unmount();
  });
});
