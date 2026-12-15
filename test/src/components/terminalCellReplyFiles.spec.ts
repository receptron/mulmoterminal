// #4065. The enlarged cell's header button for its last reply's files: shown with the count the grid
// hands it, absent at zero, and pressing it asks for the Files pane the way the path menu does.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import TerminalCell from "../../../src/components/TerminalCell.vue";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/Terminal.vue", () => ({
  default: {
    name: "TerminalView",
    props: ["sessionId", "connectKey", "cwd", "hideHeader", "launch", "customAgent", "agent", "pathMenuPicker", "remoteHost"],
    emits: ["session", "cwd"],
    template: '<div class="stub-term"><slot v-if="!hideHeader" name="header-actions" /></div>',
    methods: { terminate() {}, showHint() {}, submitText: () => true },
  },
}));

beforeEach(() => {
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({}) })) as unknown as typeof fetch;
});

const mountCell = (replyFilesMark?: number) =>
  mount(TerminalCell, {
    props: {
      uid: 1,
      cellId: "1",
      initialSessionId: "0b8f0a0e-7c55-4c1e-9e0a-3f1d2c4b5a69",
      expanded: true,
      zoomed: true,
      reorderable: false,
      initialCwd: "/work/a",
      defaultCwd: "/work",
      presets: [],
      home: "/work",
      openSessionIds: [],
      openCwds: [],
      ...(replyFilesMark === undefined ? {} : { replyFilesMark }),
    },
  });
const button = (w: ReturnType<typeof mountCell>) => w.find('[data-testid="cell-reply-files"]');

describe("the header button for the last reply's files (#4065)", () => {
  it("shows the count and asks for the Files pane when pressed", async () => {
    const w = mountCell(2);
    await flushPromises();
    expect(button(w).text()).toContain("2");
    expect(button(w).attributes("aria-label")).toContain("2");
    await button(w).trigger("click");
    expect(w.emitted("open-files")).toHaveLength(1);
    w.unmount();
  });

  it("is absent at zero and when the grid passes nothing", async () => {
    for (const mark of [0, undefined]) {
      const w = mountCell(mark);
      await flushPromises();
      expect(button(w).exists()).toBe(false);
      w.unmount();
    }
  });
});
