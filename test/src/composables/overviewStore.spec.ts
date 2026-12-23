// The overview's one copy (#4225): one read at a time, none from a hidden tab.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";

const channels = vi.hoisted(() => new Map<string, () => void>());
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, callback: () => void) => {
      channels.set(channel, callback);
      return () => channels.delete(channel);
    },
  }),
}));

import { OVERVIEW_EVENT_DELAY_MS, OVERVIEW_POLL_MS, overview, refreshOverview, useOverviewFeed } from "../../../src/composables/overviewStore";

let pending: ((name: string) => void)[] = [];
const fetched = vi.fn();
let feed: VueWrapper | null = null;

const bodyNaming = (name: string) => new Response(JSON.stringify({ waiting: [], projects: [{ key: name, name, working: 1, waiting: 0, idle: 0 }] }));
const shownName = (): string | undefined => overview.value?.projects[0]?.name;
const setVisibility = (state: "visible" | "hidden") => Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
const answerNext = async (name: string): Promise<void> => {
  pending.shift()?.(name);
  await flushPromises();
};

beforeEach(() => {
  pending = [];
  fetched.mockReset();
  vi.stubGlobal("fetch", () => {
    fetched();
    return new Promise<Response>((resolve) => pending.push((name) => resolve(bodyNaming(name))));
  });
});
afterEach(() => {
  feed?.unmount();
  feed = null;
  setVisibility("visible");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const mountFeed = (): void => {
  feed = mount(
    defineComponent({
      setup() {
        useOverviewFeed();
        return () => h("div");
      },
    }),
  );
};

describe("refreshOverview", () => {
  it("shows each answer under a stream of calls, and answers them all with one more read", async () => {
    void refreshOverview();
    void refreshOverview();
    void refreshOverview();
    expect(fetched).toHaveBeenCalledTimes(1);
    await answerNext("first");
    expect(shownName()).toBe("first");
    expect(fetched).toHaveBeenCalledTimes(2);
    await answerNext("second");
    expect(shownName()).toBe("second");
    expect(fetched).toHaveBeenCalledTimes(2);
  });
});

describe("useOverviewFeed", () => {
  it.each(["sessions", "ask-question", "asked"])("reads again shortly after %s moves, once for a burst", async (channel) => {
    vi.useFakeTimers();
    mountFeed();
    await answerNext("mounted");
    fetched.mockClear();
    channels.get(channel)?.();
    channels.get(channel)?.();
    await vi.advanceTimersByTimeAsync(OVERVIEW_EVENT_DELAY_MS);
    expect(fetched).toHaveBeenCalledTimes(1);
    await answerNext("moved");
  });

  it("reads on its own tick, but not from a hidden tab, whatever moves", async () => {
    vi.useFakeTimers();
    mountFeed();
    await answerNext("mounted");
    fetched.mockClear();
    setVisibility("hidden");
    channels.get("sessions")?.();
    await vi.advanceTimersByTimeAsync(OVERVIEW_POLL_MS);
    expect(fetched).not.toHaveBeenCalled();
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(OVERVIEW_POLL_MS);
    expect(fetched).toHaveBeenCalledTimes(1);
    await answerNext("again");
  });

  it("stops listening when it is unmounted", async () => {
    mountFeed();
    await answerNext("mounted");
    feed?.unmount();
    expect(channels.size).toBe(0);
  });
});
