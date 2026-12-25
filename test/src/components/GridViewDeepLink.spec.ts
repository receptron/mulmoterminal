// A link into the grid (#4123), through the grid the app mounts: the jump is registered there, and
// the page or zoom it lands on is the one the terminals are drawn from.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";
import { router } from "../../../src/router";
import { PAGE_SIZE } from "../../../src/components/gridTabs";
import { gridDeepLinkMissed } from "../../../src/composables/useGridDeepLink";

const connected = vi.hoisted((): { now: (isFirst: boolean) => void } => ({ now: () => undefined }));
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: () => () => {},
    onReconnect: () => () => {},
    onConnect: (cb: (isFirst: boolean) => void) => {
      connected.now = cb;
      return () => {};
    },
  }),
}));

/** Of each session whose cell saw its agent end. */
const reconnects = vi.hoisted(() => new Map<string, () => void>());
vi.mock("../../../src/composables/useTerminalConnections", async (original) => ({
  ...(await original<object>()),
  reconnectsOf: (session: string) => [reconnects.get(session)].filter(Boolean),
}));

const uuid = (n: number, digit: string): string =>
  `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${String(n).padStart(12, "0")}`;
const COUNT = PAGE_SIZE + 2;
const sessionOf = (uid: number): string => uuid(uid, "a");
const layout = (expanded: number | null, sortMode = "manual"): string =>
  JSON.stringify({
    cells: Array.from({ length: COUNT }, (_, uid) => ({
      uid,
      id: uuid(uid, "c"),
      session: sessionOf(uid),
      cwd: "/w",
      ...(uid === 1 ? { remoteHost: "wsl" } : {}),
    })),
    expanded,
    page: 0,
    nextUid: COUNT,
    sortMode,
  });

const GridStub = { name: "TerminalGrid", props: ["cells", "expandedUid"], template: '<div class="grid-stub" />' };
const GridView = (await import("../../../src/components/GridView.vue")).default;
const GridDeepLinkNotice = (await import("../../../src/components/GridDeepLinkNotice.vue")).default;

let wrapper: VueWrapper | null = null;
const open = async (url: string, expanded: number | null = null, sortMode = "manual") => {
  localStorage.setItem("grid_v2", layout(expanded, sortMode));
  await router.push(url);
  wrapper = mount(GridView, { global: { stubs: { TerminalGrid: GridStub, AppToolbar: true, SettingsModal: true } } });
  await flushPromises();
  const grid = wrapper.findComponent(GridStub);
  return { shown: (): number[] => grid.props("cells").map((cell: { uid: number }) => cell.uid), expanded: (): unknown => grid.props("expandedUid") };
};

beforeEach(() => {
  reconnects.clear();
  localStorage.clear();
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response) as typeof fetch;
});
afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  await router.replace("/terminals");
});

describe("a link into the mounted grid", () => {
  it("shows the page holding the linked cell", async () => {
    const last = COUNT - 1;
    const grid = await open(`/terminals?session=${sessionOf(last)}`);
    expect(grid.shown()).toContain(last);
    expect(grid.shown()).not.toContain(0);
    expect(router.currentRoute.value.query).toEqual({});
  });

  it("enlarges the linked cell when the grid is zoomed", async () => {
    const grid = await open(`/terminals?host=wsl&session=${sessionOf(1)}`, 0);
    expect(grid.expanded()).toBe(1);
  });

  it("opens nothing and says so for a session on another host than the link names", async () => {
    const grid = await open(`/terminals?host=wsl&session=${sessionOf(COUNT - 1)}`);
    expect(grid.shown()).toContain(0);
    expect(gridDeepLinkMissed.value).toBe(true);
  });
});

describe("a link to a session the server started, which no cell holds", () => {
  const started = (n: number, reveal: boolean) => ({ id: uuid(n, "b"), agent: "claude", cwd: "/w", reveal });
  const serve = (sessions: unknown[]): void => {
    globalThis.fetch = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (String(url).includes("/api/sessions/unplaced") ? { sessions } : {}),
    })) as unknown as typeof fetch;
  };
  const enlarged = (): unknown => {
    const grid = wrapper?.findComponent(GridStub);
    return grid?.props("cells").find((cell: { uid: number }) => cell.uid === grid.props("expandedUid"))?.session;
  };

  it("shows the new agent in the cell that the session has already, by a link and in a full grid", async () => {
    const last = sessionOf(COUNT - 1);
    const reconnect = vi.fn();
    reconnects.set(last, reconnect);
    serve([{ ...started(1, true), id: last }]);
    await open(`/terminals?session=${last}`);
    expect(reconnect).toHaveBeenCalledTimes(1);
    await router.push("/overview");
    const many = Array.from({ length: 200 }, (_, n) => started(n, false));
    serve([...many, { ...started(1, true), id: last }]);
    await router.push("/terminals");
    await flushPromises();
    expect(reconnect).toHaveBeenCalledTimes(2);
  });

  it("enlarges that one, not the last placed, on load and from another screen", async () => {
    serve([started(1, true), started(2, true)]);
    await open(`/terminals?session=${uuid(1, "b")}`, 0);
    expect(enlarged()).toBe(uuid(1, "b"));
    await router.push("/overview");
    serve([started(3, false), started(4, true)]);
    await router.push(`/terminals?session=${uuid(3, "b")}`);
    await flushPromises();
    expect(enlarged()).toBe(uuid(3, "b"));
    expect(gridDeepLinkMissed.value).toBe(false);
  });

  it("says so when the server has none to give, as for one another browser took", async () => {
    serve([]);
    await open(`/terminals?session=${uuid(1, "b")}`, 0);
    expect(gridDeepLinkMissed.value).toBe(true);
  });

  const serveLater = (sessions: unknown[]): (() => void) => {
    const waiting: (() => void)[] = [];
    globalThis.fetch = vi.fn(async (url: string) => {
      if (!String(url).includes("/api/sessions/unplaced")) return { ok: true, json: async () => ({}) };
      await new Promise<void>((resolve) => waiting.push(resolve));
      return { ok: true, json: async () => ({ sessions }) };
    }) as unknown as typeof fetch;
    return () => waiting.splice(0).forEach((resolve) => resolve());
  };
  const answerAll = async (answer: () => void): Promise<void> => {
    answer();
    await flushPromises();
    answer();
    await flushPromises();
  };

  const shownCells = (): { session: string }[] => wrapper?.findComponent(GridStub).props("cells");
  const askedForUnplaced = (): number => vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => String(url).includes("/api/sessions/unplaced")).length;

  // The whole guarantee about the view, the page and the keyboard: with no cell added, no sort moves and nothing attaches.
  it("places no other session for a link to one that has its cell", async () => {
    await open("/terminals", 0);
    await router.push("/overview");
    serve([started(1, true)]);
    await router.push(`/terminals?session=${sessionOf(3)}`);
    await flushPromises();
    expect(enlarged()).toBe(sessionOf(3));
    expect(shownCells()).toHaveLength(COUNT);
    expect(askedForUnplaced()).toBe(0);
  });

  it("places the linked session and no other", async () => {
    await open("/terminals", 0);
    await router.push("/overview");
    serve([started(1, true), started(2, false), started(3, true)]);
    await router.push(`/terminals?session=${uuid(2, "b")}`);
    await flushPromises();
    expect(enlarged()).toBe(uuid(2, "b"));
    expect(shownCells()).toHaveLength(COUNT + 1);
  });

  it("places no other when the first connection comes after an arrival by a link, but does at the next", async () => {
    serve([started(1, true), started(2, false)]);
    await open(`/terminals?session=${uuid(2, "b")}`, 0);
    connected.now(true);
    await flushPromises();
    expect(shownCells()).toHaveLength(COUNT + 1);
    connected.now(false);
    await flushPromises();
    expect(shownCells()).toHaveLength(COUNT + 2);
  });

  it("keeps the linked cell in front when the first connection comes after a link followed on the grid itself", async () => {
    await open("/terminals", 0);
    serve([started(1, true)]);
    const asked = askedForUnplaced();
    await router.push(`/terminals?session=${sessionOf(3)}`);
    await flushPromises();
    connected.now(true);
    await flushPromises();
    expect([enlarged(), askedForUnplaced()]).toEqual([sessionOf(3), asked]);
    connected.now(false);
    await flushPromises();
    expect(shownCells()).toHaveLength(COUNT + 1);
  });

  it("places what it missed at the first reconnection, when the page was connected before the grid came", async () => {
    await open(`/terminals?session=${sessionOf(3)}`, 0);
    serve([started(1, true)]);
    connected.now(false);
    await flushPromises();
    expect(shownCells()).toHaveLength(COUNT + 1);
  });

  it("goes by the last arrival when the first connection comes late, after a link or after a visit without one", async () => {
    await open("/terminals", 0);
    await router.push("/overview");
    serve([started(1, true)]);
    await router.push(`/terminals?session=${sessionOf(3)}`);
    await flushPromises();
    connected.now(true);
    await flushPromises();
    expect(enlarged()).toBe(sessionOf(3));
    expect(askedForUnplaced()).toBe(0);
    wrapper?.unmount();

    serve([]);
    await open(`/terminals?session=${sessionOf(3)}`, 0);
    await router.push("/overview");
    await router.push("/terminals");
    await flushPromises();
    const asked = askedForUnplaced();
    connected.now(true);
    await flushPromises();
    expect(askedForUnplaced()).toBe(asked + 1);
  });

  it("takes going to the office and back, by no link, for an arrival of its own", async () => {
    await open(`/terminals?session=${sessionOf(3)}`, 0);
    serve([started(1, true)]);
    expect(askedForUnplaced()).toBe(0);
    await router.push("/office");
    await router.push("/terminals");
    await flushPromises();
    expect(shownCells()).toHaveLength(COUNT + 1);
  });

  it("drops what an ordinary visit had asked for before the link, and what waited behind it", async () => {
    await open("/terminals", 0);
    await router.push("/overview");
    const answer = serveLater([started(1, true)]);
    await router.push("/terminals");
    await router.push("/overview");
    await router.push("/terminals");
    await flushPromises();
    await router.push("/overview");
    await router.push(`/terminals?session=${sessionOf(3)}`);
    await answerAll(answer);
    expect(enlarged()).toBe(sessionOf(3));
    expect(shownCells()).toHaveLength(COUNT);
    expect(askedForUnplaced()).toBe(1);
    serve([started(1, true)]);
    await router.push("/overview");
    await router.push("/terminals");
    await flushPromises();
    expect(enlarged()).toBe(uuid(1, "b"));
  });

  it("still brings a new session to the front when the user comes to the grid by no link", async () => {
    await open("/terminals", 0);
    await router.push("/overview");
    serve([started(1, true)]);
    await router.push("/terminals");
    await flushPromises();
    expect(enlarged()).toBe(uuid(1, "b"));
  });

  it("does not take the screen from a user who has done something since", async () => {
    await open("/terminals", 0);
    const answer = serveLater([started(1, true), started(2, true)]);
    await router.push(`/terminals?session=${uuid(1, "b")}`);
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    await answerAll(answer);
    expect(enlarged()).toBe(sessionOf(0));
    expect(shownCells()).toHaveLength(COUNT);
    expect(gridDeepLinkMissed.value).toBe(false);
  });

  it("places nothing for a link another link has replaced, whose cell is here", async () => {
    await open("/terminals", 0);
    const answer = serveLater([started(1, true)]);
    await router.push(`/terminals?session=${uuid(1, "b")}`);
    await flushPromises();
    await router.push(`/terminals?session=${sessionOf(3)}`);
    await answerAll(answer);
    expect(enlarged()).toBe(sessionOf(3));
    expect(shownCells()).toHaveLength(COUNT);
  });

  it("leaves the tiles of a sorted page as they are for a user who has done something since", async () => {
    await open("/terminals", null, "priority");
    const before = shownCells().map(({ session }) => session);
    const answer = serveLater([started(1, true)]);
    await router.push(`/terminals?session=${uuid(1, "b")}`);
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    await answerAll(answer);
    expect(shownCells().map(({ session }) => session)).toEqual(before);
  });

  it("leaves a user alone who has gone into a preview since, whose input this window never hears", async () => {
    await open("/terminals", 0);
    const preview = document.body.appendChild(document.createElement("iframe"));
    preview.tabIndex = 0;
    try {
      const answer = serveLater([started(1, true)]);
      await router.push(`/terminals?session=${uuid(1, "b")}`);
      await flushPromises();
      preview.focus();
      expect(document.activeElement).toBe(preview);
      await answerAll(answer);
      expect(enlarged()).toBe(sessionOf(0));
      expect(shownCells()).toHaveLength(COUNT);
    } finally {
      preview.remove();
    }
  });

  it("still follows a link that came while a preview had the keyboard", async () => {
    await open("/terminals", 0);
    const preview = document.body.appendChild(document.createElement("iframe"));
    preview.tabIndex = 0;
    preview.focus();
    try {
      serve([started(1, true)]);
      await router.push(`/terminals?session=${uuid(1, "b")}`);
      await flushPromises();
      expect(enlarged()).toBe(uuid(1, "b"));
    } finally {
      preview.remove();
    }
  });

  it("does not come back for a user who left while it was being asked for", async () => {
    await open("/terminals", 0);
    const answer = serveLater([]);
    await router.push(`/terminals?session=${uuid(1, "b")}`);
    await flushPromises();
    await router.push("/overview");
    await answerAll(answer);
    expect(gridDeepLinkMissed.value).toBe(false);
  });
});

describe("the miss note", () => {
  const region = (notice: VueWrapper) => notice.get('[data-testid="grid-deep-link-notice"]');
  afterEach(() => {
    gridDeepLinkMissed.value = false;
  });

  it("puts the message into a status region already in the page, when the miss came before it mounted", async () => {
    gridDeepLinkMissed.value = true;
    const notice = mount(GridDeepLinkNotice);
    const live = region(notice).element;
    expect(region(notice).attributes()).toMatchObject({ role: "status", "aria-live": "polite" });
    expect(live.textContent?.trim()).toBe("");
    await nextTick();
    expect(region(notice).element).toBe(live);
    expect(live.textContent).toContain("not in your grid");
    notice.unmount();
  });

  it("puts the message into the same region for a miss after it mounted, and takes it out again", async () => {
    const notice = mount(GridDeepLinkNotice);
    const live = region(notice).element;
    expect(live.textContent?.trim()).toBe("");
    gridDeepLinkMissed.value = true;
    await nextTick();
    expect(region(notice).element).toBe(live);
    expect(live.textContent).toContain("not in your grid");
    gridDeepLinkMissed.value = false;
    await nextTick();
    expect(live.textContent?.trim()).toBe("");
    notice.unmount();
  });
});
