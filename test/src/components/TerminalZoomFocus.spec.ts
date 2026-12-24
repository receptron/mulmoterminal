// A terminal takes the keyboard as it becomes the enlarged one, unless a closed cell handed it the place (#4216).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { mount } from "@vue/test-utils";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
const focused = vi.hoisted(() => [] as string[]);
vi.mock("../../../src/composables/useTerminalConnections", async () => ({
  connView: (await import("vue")).reactive(new Map()),
  focus: (key: string) => focused.push(key),
  attach: () => {},
  detach: () => {},
  release: () => {},
  fit: () => {},
  setFont: () => {},
  setTheme: () => {},
  sendView: () => {},
  isClaudeTarget: () => false,
}));
import Terminal from "../../../src/components/Terminal.vue";
import { noteEnlargedByClose, suppressAttachFocusUntilSettled } from "../../../src/composables/sortEntrantFocus";
import { FLIP_MS } from "../../../src/components/cellFlip";

const UID = 7;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({}) })),
  );
});
afterEach(() => {
  noteEnlargedByClose(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  { by: "a closed cell", suppressed: [UID], times: 0 },
  { by: "the user, as another cell is held back", suppressed: [UID + 1], times: 2 },
])("enlarged by $by", async ({ suppressed, times }) => {
  const w = mount(Terminal, {
    attrs: { "data-uid": UID },
    props: { persistKey: "cell-b", connectKey: 1, sessionId: null, zoomed: true, expanded: false },
    attachTo: document.body,
  });
  await nextTick();
  focused.length = 0;
  const patched = w.setProps({ expanded: true });
  suppressAttachFocusUntilSettled(suppressed);
  await patched;
  await nextTick();
  vi.advanceTimersByTime(FLIP_MS * 2);
  expect(focused).toHaveLength(times);
  w.unmount();
});

// The second time is after the animation, long enough for the user to have gone somewhere else.
it.each([
  { by: "a closed cell", noted: UID, times: 1 },
  { by: "the user", noted: null, times: 2 },
])("enlarged by $by, asks again after the user went to type elsewhere: $times", async ({ noted, times }) => {
  const w = mount(Terminal, {
    attrs: { "data-uid": UID },
    props: { persistKey: "cell-b", connectKey: 1, sessionId: null, zoomed: true, expanded: false },
    attachTo: document.body,
  });
  await nextTick();
  focused.length = 0;
  noteEnlargedByClose(noted);
  await w.setProps({ expanded: true });
  await nextTick();
  expect(focused).toHaveLength(1);
  const elsewhere = document.body.appendChild(document.createElement("input"));
  elsewhere.focus();
  vi.advanceTimersByTime(FLIP_MS * 2);
  expect(focused).toHaveLength(times);
  elsewhere.remove();
  w.unmount();
});
