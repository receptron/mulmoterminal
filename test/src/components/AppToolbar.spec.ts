import { nextTick } from "vue";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { officeMode } from "../../../src/composables/officeMode";
import { mount, flushPromises } from "@vue/test-utils";
import AppToolbar from "../../../src/components/AppToolbar.vue";
import { router } from "../../../src/router/index";
import { githubGotoIndex } from "../../../src/composables/useGithubView";
import { setToolbarPins } from "../../../src/composables/toolbarPins";
import { holdCollectionChat, resetCollectionChats } from "../../../src/composables/collectionChatSessions";
import { collectionChatKey } from "../../../src/composables/collectionChatKey";
import type { SpawnedChatRequest } from "../../../src/composables/useSpawnedChat";
import type { Shortcut } from "../../../common/shortcuts";
import { closeCommandPalette, paletteOpen } from "../../../src/composables/commandPalette";
import { useAppConfig } from "../../../src/composables/useAppConfig";
import { setWorklogEnabled } from "../../../src/composables/worklog";
import { listRooms } from "../../../src/composables/useRooms";

// The pinned favourites the toolbar draws from (#1984). Stubbed rather than fetched: the real store
// loads them over /api/shortcuts, which is a request every mount in this file would otherwise make.
const pinned = vi.hoisted((): { current: Shortcut[] } => ({ current: [] }));
vi.mock("../../../src/composables/useShortcuts", async () => {
  const { computed } = await import("vue");
  return { useShortcuts: () => ({ shortcuts: computed(() => pinned.current) }) };
});

const helpOpened = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../../src/components/helpChat", () => ({
  HELP_SKILL: "mulmoterminal-help",
  openHelpChat: async () => {
    helpOpened.count += 1;
    return null;
  },
}));

// The toolbar is ONE component rendered by both views (GridView and App), so which buttons
// it offers is decided by the route, not by a prop (#886).
const settle = () => flushPromises();

const labelsOf = (wrapper: ReturnType<typeof mount>): string[] =>
  wrapper
    .findAll("nav[aria-label='Views'] button")
    .map((b) => b.attributes("aria-label") ?? b.attributes("data-tip") ?? "")
    .filter(Boolean);

// Rooms, Blueprints and Worklog live in the feature menu (#2341), which is teleported to <body>.
const FEATURE_TRIGGER = "More features";
const featureMenuTrigger = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll("nav[aria-label='Views'] button").find((b) => b.attributes("aria-label") === FEATURE_TRIGGER);
const featureMenuItems = async (wrapper: ReturnType<typeof mount>): Promise<string[]> => {
  await featureMenuTrigger(wrapper)?.trigger("click");
  await settle();
  const items = [...document.querySelectorAll('[data-testid="feature-menu"] [role="menuitem"]')].map((el) => el.getAttribute("data-testid") ?? "");
  wrapper.unmount();
  return items;
};

const mountAt = async (path: string) => {
  await router.push(path);
  await settle();
  const wrapper = mount(AppToolbar, { global: { plugins: [router], stubs: { NotificationBell: true, RemoteHostControl: true } } });
  await settle();
  return wrapper;
};

// The three optional-feature entries answer to their setup. The rooms count is module state fed by
// /api/rooms, so the stub decides it and every test puts it back to none.
let roomsOnServer: string[] = [];
const realFetch = globalThis.fetch;
const stubRoomsApi = (): void => {
  globalThis.fetch = vi.fn(async (url: unknown) =>
    String(url) === "/api/rooms" ? new Response(JSON.stringify({ rooms: roomsOnServer })) : new Response("{}", { status: 404 }),
  ) as unknown as typeof fetch;
};
const setUpEverything = (): void => {
  useAppConfig().prRepos.value = ["owner/repo"];
  setWorklogEnabled(true);
};
const setUpNothing = async (): Promise<void> => {
  useAppConfig().prRepos.value = [];
  setWorklogEnabled(false);
  roomsOnServer = [];
  stubRoomsApi();
  await listRooms();
};

describe("AppToolbar entries for optional features", () => {
  beforeEach(async () => {
    await setUpNothing();
    await router.push("/terminals");
    await settle();
  });
  afterEach(async () => {
    await setUpNothing();
    globalThis.fetch = realFetch;
  });

  it("leaves out Pull requests while it is not set up", async () => {
    expect(labelsOf(await mountAt("/terminals"))).not.toContain("Pull requests");
  });

  it("leaves Rooms and Worklog out of the feature menu while they are not set up, and keeps Blueprints, Skills and Processes", async () => {
    expect(await featureMenuItems(await mountAt("/terminals"))).toEqual([
      "feature-menu-library",
      "feature-menu-blueprints",
      "feature-menu-skills",
      "feature-menu-processes",
      "feature-menu-usage",
      "feature-menu-automations",
    ]);
  });

  it.each(["Rooms", "Worklog", "Blueprints"])("offers no %s button on the toolbar itself", async (label) => {
    setUpEverything();
    roomsOnServer = ["standup"];
    stubRoomsApi();
    const labels = labelsOf(await mountAt("/terminals"));
    expect(labels).not.toContain(label);
    expect(labels).toContain(FEATURE_TRIGGER);
  });

  it("offers Pull requests once a repository is configured", async () => {
    useAppConfig().prRepos.value = ["owner/repo"];
    const wrapper = await mountAt("/terminals");
    expect(labelsOf(wrapper)).toContain("Pull requests");
    // GitHub's own mark: the list is GitHub's pull requests, which the mark says and a shape cannot.
    expect(wrapper.find("button[aria-label='Pull requests'] svg").attributes("data-github-icon")).toBe("mark-github");
  });

  it("offers Worklog in the feature menu once it is turned on", async () => {
    setWorklogEnabled(true);
    expect(await featureMenuItems(await mountAt("/terminals"))).toEqual([
      "feature-menu-library",
      "feature-menu-blueprints",
      "feature-menu-skills",
      "feature-menu-processes",
      "feature-menu-worklog",
      "feature-menu-usage",
      "feature-menu-automations",
    ]);
  });

  it("offers Rooms in the feature menu once the server lists a room, read when the toolbar mounts", async () => {
    roomsOnServer = ["standup"];
    expect(await featureMenuItems(await mountAt("/terminals"))).toEqual([
      "feature-menu-rooms",
      "feature-menu-library",
      "feature-menu-blueprints",
      "feature-menu-skills",
      "feature-menu-processes",
      "feature-menu-usage",
      "feature-menu-automations",
    ]);
  });

  it.each([
    ["rooms", "/rooms", undefined],
    ["library", "/library", undefined],
    ["blueprints", "/blueprints", undefined],
    ["skills", "/skills", undefined],
    ["processes", "/processes", undefined],
    ["automations", "/automations", undefined],
    ["worklog", "/wiki", "worklog"],
  ])("opens %s from its menu entry", async (entry, path, tag) => {
    roomsOnServer = ["standup"];
    setWorklogEnabled(true);
    const wrapper = await mountAt("/terminals");
    await featureMenuTrigger(wrapper)?.trigger("click");
    await settle();
    document.querySelector<HTMLElement>(`[data-testid="feature-menu-${entry}"]`)?.click();
    await settle();
    expect(router.currentRoute.value.path).toBe(path);
    expect(router.currentRoute.value.query.tag).toBe(tag);
    expect(document.querySelector('[data-testid="feature-menu"]')).toBeNull();
    wrapper.unmount();
  });
});

// The roster/strip switch changes the grid's zoomed layout, so it goes with the grid's own controls:
// under an overlay it flipped a layout nobody could see.
describe("AppToolbar roster/strip switch", () => {
  const mountWithZoom = async (path: string) => {
    await router.push(path);
    await settle();
    const wrapper = mount(AppToolbar, {
      props: { showViewToggle: true, listMode: true },
      global: { plugins: [router], stubs: { NotificationBell: true, RemoteHostControl: true } },
    });
    await settle();
    return wrapper;
  };
  // It sits at the right end, outside the Views nav, so read every button.
  const allLabels = (wrapper: ReturnType<typeof mount>): string[] => wrapper.findAll("button").map((b) => b.attributes("aria-label") ?? "");

  it("is offered on the grid while a cell is enlarged", async () => {
    expect(allLabels(await mountWithZoom("/terminals"))).toContain("Show thumbnail strip");
  });

  it.each(["/wiki", "/collections", "/github", "/rooms"])("is not offered on %s", async (path) => {
    expect(allLabels(await mountWithZoom(path))).not.toContain("Show thumbnail strip");
  });
});

describe("AppToolbar per-view buttons", () => {
  beforeEach(async () => {
    await router.push("/terminals");
    await settle();
  });
  afterEach(() => {
    useAppConfig().prRepos.value = [];
    setWorklogEnabled(false);
  });

  // Collections is the DOOR to the workspace's own data, and it stands beside the views it is a
  // peer of. It used to be single-view only (#886), which left the content surfaces with no way in
  // at all once that view goes.
  it("offers Collections from the grid", async () => {
    expect(labelsOf(await mountAt("/terminals"))).toEqual(expect.arrayContaining(["Terminals", "Overview", "Collections"]));
  });

  // Its siblings are NOT always present: one door, not five. A terminal user's row does not grow
  // by four buttons for surfaces they are not in.
  it("does not offer the other content surfaces from the grid", async () => {
    const labels = labelsOf(await mountAt("/terminals"));
    expect(labels).not.toContain("Feeds");
    expect(labels).not.toContain("Wiki");
    expect(labels).not.toContain("Accounting");
    expect(labels).not.toContain("Files");
  });

  // ...and they appear once you are inside, which is what makes the single button a door rather
  // than a dead end.
  it("reveals the sibling surfaces inside the content section", async () => {
    const labels = labelsOf(await mountAt("/collections"));
    expect(labels).toEqual(expect.arrayContaining(["Collections", "Feeds", "Wiki", "Files"]));
  });

  it.each(["/feeds", "/wiki", "/accounting", "/files"])("keeps them revealed on %s, so moving between them does not blink", async (path) => {
    expect(labelsOf(await mountAt(path))).toEqual(expect.arrayContaining(["Feeds", "Wiki", "Files"]));
  });

  // Accounting's entry is on the Collections screen itself, first on its top row.
  it.each(["/terminals", "/collections", "/accounting"])("offers no Accounting button of its own on %s", async (path) => {
    expect(labelsOf(await mountAt(path))).not.toContain("Accounting");
  });

  // Work under supervision sits with the terminals rather than behind the Collections door, which
  // is why these are not in CONTENT_ROUTES — offered once the feature is set up.
  it("offers Pull requests on the grid once it is set up", async () => {
    setUpEverything();
    expect(labelsOf(await mountAt("/terminals"))).toContain("Pull requests");
  });

  it("offers the feature menu on the grid", async () => {
    expect(labelsOf(await mountAt("/terminals"))).toContain(FEATURE_TRIGGER);
  });

  it("passes the ordering chosen in the menu on as set-sort", async () => {
    const wrapper = await mountAt("/terminals");
    const trigger = wrapper.findAll("button").find((b) => (b.attributes("aria-label") ?? "").startsWith("Grid cell ordering:"));
    await trigger?.trigger("click");
    await settle();
    document.querySelector<HTMLElement>('[data-testid="sort-mode-priority"]')?.click();
    await settle();
    expect(wrapper.emitted("set-sort")).toEqual([["priority"]]);
  });

  it("offers the grid-running controls on the grid", async () => {
    // The ordering control's accessible name carries the CURRENT mode ("Grid cell ordering:
    // Manual"), because with three modes there is no binary aria-pressed to read it from — so
    // match the stable prefix rather than a fixed string (#876).
    const labels = labelsOf(await mountAt("/terminals"));
    expect(labels).toContain("New terminal");
    expect(labels.some((label) => label.startsWith("Grid cell ordering:"))).toBe(true);
  });

  // ...and NOT while a full-screen overlay covers it. They act on cells nobody can see — a new
  // terminal appearing behind the wiki, an ordering change nobody watches — and the rate gauge is
  // status for a view that is not showing.
  it.each(["/collections", "/wiki", "/files", "/accounting", "/prs"])("hides the grid's own controls on %s", async (path) => {
    const labels = labelsOf(await mountAt(path));
    expect(labels).not.toContain("Pull requests");
    expect(labels).not.toContain(FEATURE_TRIGGER);
    expect(labels).not.toContain("New terminal");
    expect(labels.some((label) => label.startsWith("Grid cell ordering:"))).toBe(false);
  });

  // Nobody is stranded by that: the switch group never hides, so Grid view brings the terminals
  // back and their controls with them.
  it.each(["/collections", "/prs"])("keeps the way back to the grid from %s", async (path) => {
    expect(labelsOf(await mountAt(path))).toContain("Terminals");
  });

  // PRs is the one overlay that is NOT content — it is work under supervision, which belongs with
  // the terminals — so opening it does not reveal the content siblings. The grid's own controls go
  // with the grid, including the PRs button itself: the overlay covers the cells they act on.
  it("shows neither the content siblings nor the grid controls while PRs is open", async () => {
    await router.push("/terminals");
    await settle();
    githubGotoIndex();
    await settle();

    const labels = labelsOf(mount(AppToolbar, { global: { plugins: [router], stubs: { NotificationBell: true, RemoteHostControl: true } } }));
    expect(labels).not.toContain("Feeds");
    expect(labels).not.toContain("Accounting");
    expect(labels).not.toContain("New terminal");
    expect(labels).toContain("Terminals"); // ...and the way back is always there
  });

  // Regression: the button SET follows the view underneath, but the HIGHLIGHT follows the
  // route. Answering both with one flag lit up Grid view AND Pull requests at once — and,
  // because the overlays live inside App.vue's `!isGrid` block, also stopped the panel
  // rendering at all: the URL changed and the grid just stayed on screen (#892).
  const activeLabels = (wrapper: ReturnType<typeof mount>): string[] =>
    wrapper
      .findAll("nav[aria-label='Views'] button")
      .filter((b) => b.classes().includes("bg-accent-bg"))
      .map((b) => b.attributes("aria-label") ?? b.attributes("data-tip") ?? "");

  // Codex, on this PR. The door has to stay lit on the DETAIL pages, not just the index — opening
  // one of the things behind it does not take you out of the section. With the grid's own controls
  // hidden under an overlay, nothing else would be lit either, so the toolbar would show no
  // selected destination at all while you are plainly inside collections.
  it.each([
    ["/collections/todos", "Collections"],
    ["/feeds/news", "Feeds"],
    // Accounting is reached from the Collections screen, so its view is behind that door too.
    ["/accounting", "Collections"],
  ])("keeps the door lit on %s", async (path, label) => {
    const wrapper = await mountAt(path);
    const lit = wrapper
      .findAll("nav[aria-label='Views'] button")
      .filter((b) => b.classes().includes("bg-accent-bg"))
      .map((b) => b.attributes("aria-label"));
    expect(lit).toEqual([label]);
  });

  it("lights the collections door for a collection and not for a feed, on their detail pages", async () => {
    // The two doors must not both light: they are different sections that share a component.
    const wrapper = await mountAt("/collections/todos");
    const labels = wrapper
      .findAll("nav[aria-label='Views'] button")
      .filter((b) => b.classes().includes("bg-accent-bg"))
      .map((b) => b.attributes("aria-label"));
    expect(labels).not.toContain("Feeds");
  });

  it("highlights at most one view, and the grid only while it is showing", async () => {
    await router.push("/terminals");
    await settle();
    const onGrid = mount(AppToolbar, { global: { plugins: [router], stubs: { NotificationBell: true, RemoteHostControl: true } } });
    expect(activeLabels(onGrid)).toEqual(["Terminals"]);

    // Inside the content section the door stays lit, so there is always something saying where
    // you are.
    await router.push("/collections");
    await settle();
    const onCollections = mount(AppToolbar, { global: { plugins: [router], stubs: { NotificationBell: true, RemoteHostControl: true } } });
    expect(activeLabels(onCollections)).toEqual(["Collections"]);

    // PRs is the one place with NO highlight: its own button hides with the grid controls, so
    // nothing in the nav is lit. A consequence of hiding them, recorded rather than discovered.
    githubGotoIndex();
    await settle();
    const onPrs = mount(AppToolbar, { global: { plugins: [router], stubs: { NotificationBell: true, RemoteHostControl: true } } });
    expect(activeLabels(onPrs)).toEqual([]);
  });
});

// #941: the view switch is the only group in the nav that changes WHICH VIEW you are in. It is
// fenced off with a rule; the group makes that structure reach a screen reader too, which a
// border alone never does.
describe("AppToolbar overview door (#4225)", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  const waitingRow = (session: string) => ({ session, project: "me/app", title: "", question: null, answerable: true, asked: null });
  const serve = (waiting: unknown[], issues: unknown = []): void => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
      String(url) === "/api/overview" ? new Response(JSON.stringify({ waiting, projects: [], issues })) : new Response("{}", { status: 404 }),
    );
  };

  it("wears how many are waiting, in its name too, and nothing when none is", async () => {
    serve([waitingRow("a"), waitingRow("b")]);
    const busy = await mountAt("/terminals");
    expect(busy.get("[data-testid=overview-badge]").text()).toBe("2");
    expect(labelsOf(busy)).toContain("Overview (Waiting for you: 2)");
    busy.unmount();
    serve([]);
    const quiet = await mountAt("/terminals");
    expect(quiet.find("[data-testid=overview-badge]").exists()).toBe(false);
    quiet.unmount();
  });

  it("says in its name that the issues could not be read, so the count may leave some out", async () => {
    serve([waitingRow("a")], null);
    const partly = await mountAt("/terminals");
    expect(labelsOf(partly)).toContain("Overview (Waiting for you: 1, The list of issues could not be read. Trying again shortly.)");
    partly.unmount();
    // What was read is kept for the page, so for the next test too.
    serve([]);
    (await mountAt("/terminals")).unmount();
  });
});

describe("AppToolbar view-switch grouping", () => {
  const switchGroup = (wrapper: ReturnType<typeof mount>) => wrapper.find("nav[aria-label='Views'] [role='group'][aria-label='Switch view']");

  // Collections joined the group when it became a peer of the two views rather than a surface
  // reachable only from one of them. It belongs INSIDE for the reason the group exists: it changes
  // which view fills the screen, where everything to the right of the rule acts within the view
  // you are already in.
  it("groups the three places", async () => {
    const group = switchGroup(await mountAt("/terminals"));
    expect(group.exists()).toBe(true);
    expect(group.findAll("button").map((b) => b.attributes("aria-label"))).toEqual(["Terminals", "Overview", "Collections"]);
  });

  // The rule is the separator. Losing it turns the nav back into one undifferentiated row,
  // which is the whole bug — and a class change is exactly the edit that would do it silently.
  it("carries the separating rule", async () => {
    expect(switchGroup(await mountAt("/terminals")).classes()).toContain("border-r");
  });

  // Everything else stays OUTSIDE the group — a button that acts WITHIN the current view, swept
  // in, would read as a view switch to a screen reader and sit on the wrong side of the rule.
  it("leaves the within-view buttons out of the group", async () => {
    // The grid, because that is where within-view buttons actually are — New terminal, the
    // ordering control, PRs. On /chat the nav is now the group alone (its content surfaces moved
    // behind the Collections door), so asserting there would pass on an empty nav.
    const wrapper = await mountAt("/terminals");
    const grouped = switchGroup(wrapper).findAll("button").length;
    expect(wrapper.findAll("nav[aria-label='Views'] button").length).toBeGreaterThan(grouped);
  });

  // The revealed siblings are within-view buttons: they move you around INSIDE the content
  // section, so they belong beyond the rule even though the door to that section is inside it.
  it("leaves the revealed siblings out of the group", async () => {
    const group = switchGroup(await mountAt("/collections"));
    expect(group.findAll("button").map((b) => b.attributes("aria-label"))).toEqual(["Terminals", "Overview", "Collections"]);
  });
});

// #2001: a chat running in the collection pane is not a grid cell, so nothing else on this screen
// says it exists. The door it lives behind wears the count.
describe("AppToolbar collection chat badge", () => {
  const works = collectionChatKey({ mode: "detail", kind: "collection", slug: "works" }, null) ?? "";
  const chat = (id: string): SpawnedChatRequest => ({ id, agent: "claude", draft: false });
  const badge = (wrapper: ReturnType<typeof mount>) => wrapper.findAll("nav[aria-label='Views'] span").filter((s) => /^\d+$|99\+/.test(s.text().trim()));
  const door = (wrapper: ReturnType<typeof mount>) =>
    wrapper.findAll("nav[aria-label='Views'] button").find((b) => (b.attributes("aria-label") ?? "").startsWith("Collections"));

  beforeEach(resetCollectionChats);
  afterEach(resetCollectionChats);

  it("wears nothing while no chat is running there", async () => {
    const wrapper = await mountAt("/terminals");
    expect(badge(wrapper)).toHaveLength(0);
    expect(door(wrapper)?.attributes("aria-label")).toBe("Collections"); // ...and the name is unchanged
  });

  it("counts the chats filed under collections", async () => {
    holdCollectionChat(works, chat("a"));
    holdCollectionChat(works, chat("b"));
    const wrapper = await mountAt("/terminals");
    expect(badge(wrapper)[0].text()).toBe("2");
  });

  // The badge is aria-hidden, so the accessible name has to say it too — otherwise a screen reader
  // is told less than the screen shows.
  it("says it in the button's own name", async () => {
    holdCollectionChat(works, chat("a"));
    const wrapper = await mountAt("/terminals");
    expect(door(wrapper)?.attributes("aria-label")).toBe("Collections — 1 chat open here");
  });
});

// #1984: a few pinned collections get a permanent button here, so opening one is a single press
// instead of Collections-then-the-row-inside-it.
describe("AppToolbar pinned collections", () => {
  const works: Shortcut = { kind: "collection", slug: "works", title: "Work log", icon: "task" };
  const news: Shortcut = { kind: "feed", slug: "news", title: "News", icon: "rss_feed" };
  const pinGroup = (wrapper: ReturnType<typeof mount>) => wrapper.find("nav[aria-label='Views'] [role='group'][aria-label='Pinned collections and feeds']");

  beforeEach(() => {
    pinned.current = [works, news];
    setToolbarPins([]);
  });

  afterEach(() => {
    pinned.current = [];
    setToolbarPins([]);
  });

  // The empty case is the one that must not cost anything: an install that promoted nothing has to
  // get the header it had, rule included.
  it("draws nothing at all while none is promoted", async () => {
    const wrapper = await mountAt("/terminals");
    expect(pinGroup(wrapper).exists()).toBe(false);
    expect(labelsOf(wrapper)).not.toContain("Work log");
  });

  it("offers the promoted ones, in the configured order", async () => {
    setToolbarPins(["feed:news", "collection:works"]);
    const group = pinGroup(await mountAt("/terminals"));
    expect(group.findAll("button").map((b) => b.attributes("aria-label"))).toEqual(["News", "Work log"]);
  });

  // Only the promoted ones: the whole point is that the row does not grow by every favourite.
  it("leaves the un-promoted favourites off the toolbar", async () => {
    setToolbarPins(["collection:works"]);
    expect(labelsOf(await mountAt("/terminals"))).not.toContain("News");
  });

  // Not a grid control: it changes which view fills the screen, so it stays put when you are
  // inside the content section rather than moving with the buttons that act on cells.
  it.each(["/terminals", "/collections", "/wiki"])("keeps them on %s", async (path) => {
    setToolbarPins(["collection:works"]);
    expect(labelsOf(await mountAt(path))).toContain("Work log");
  });

  // Their own fenced group, on the view-switch side of the rule — pressing one leaves the view you
  // are in, which is what everything left of the fence does.
  it("fences them off without joining the view switch", async () => {
    setToolbarPins(["collection:works"]);
    const wrapper = await mountAt("/terminals");
    expect(pinGroup(wrapper).classes()).toContain("border-r");
    const switchGroup = wrapper.find("nav[aria-label='Views'] [role='group'][aria-label='Switch view']");
    expect(switchGroup.findAll("button").map((b) => b.attributes("aria-label"))).toEqual(["Terminals", "Overview", "Collections"]);
  });

  it("opens the collection in one press", async () => {
    setToolbarPins(["collection:works"]);
    const wrapper = await mountAt("/terminals");
    await pinGroup(wrapper).findAll("button")[0].trigger("click");
    await settle();
    expect(router.currentRoute.value.path).toBe("/collections/works");
  });

  it("lights the one you are looking at", async () => {
    setToolbarPins(["collection:works", "feed:news"]);
    const wrapper = await mountAt("/collections/works");
    const lit = pinGroup(wrapper)
      .findAll("button")
      .filter((b) => b.classes().includes("bg-accent-bg"))
      .map((b) => b.attributes("aria-label"));
    expect(lit).toEqual(["Work log"]);
  });

  // The title and icon come from the pin, so a favourite that is gone — unpinned here or in
  // MulmoClaude, which writes the same file — has nothing to draw and is skipped rather than
  // rendered as a blank button.
  it("skips a promoted key whose pin is gone", async () => {
    setToolbarPins(["collection:works", "collection:deleted"]);
    const group = pinGroup(await mountAt("/terminals"));
    expect(group.findAll("button").map((b) => b.attributes("aria-label"))).toEqual(["Work log"]);
  });
});

// #2266. The palette is reachable with no key bound: the toolbar has a button for it.
describe("AppToolbar — command palette", () => {
  it("opens the command palette from its button", async () => {
    const wrapper = await mountAt("/terminals");
    const button = wrapper.findAll("button").find((b) => (b.attributes("data-tip") ?? "") === "Commands");
    expect(button).toBeDefined();
    await button?.trigger("click");
    await flushPromises();
    expect(paletteOpen.value).toBe(true);
    expect(document.querySelector('[data-testid="command-palette"]')).not.toBeNull();
    closeCommandPalette();
    wrapper.unmount();
  });
});

// One press, no dialog (#2984): the help desk reads and edits nothing, so there is nothing to confirm.
describe("AppToolbar help icon", () => {
  it("sits beside the gear and opens the help desk on the press", async () => {
    helpOpened.count = 0;
    const wrapper = await mountAt("/terminals");
    const help = wrapper.get('[data-testid="toolbar-help"]');
    expect(help.attributes("aria-label")).toBe("Help — ask about MulmoTerminal");
    await help.trigger("click");
    expect(helpOpened.count).toBe(1);
    wrapper.unmount();
  });
});

// plans/feat-office-toolbar-switch.md: the office is a mode, with places of its own.
describe("AppToolbar in the office", () => {
  const switchOf = (wrapper: ReturnType<typeof mount>): string[] =>
    wrapper.findAll("[role='group'][aria-label='Switch view'] button").map((b) => b.attributes("aria-label") ?? "");
  const placesOf = (wrapper: ReturnType<typeof mount>): string[] => wrapper.findAll('[data-testid="office-places"] button').map((b) => b.text());
  const litPlace = (wrapper: ReturnType<typeof mount>): string[] =>
    wrapper
      .findAll('[data-testid="office-places"] button')
      .filter((b) => b.attributes("aria-current") === "page")
      .map((b) => b.attributes("data-testid") ?? "");
  const pressed = (wrapper: ReturnType<typeof mount>, label: string) => wrapper.findAll("button").find((b) => b.attributes("aria-label") === label);
  const press = async (wrapper: ReturnType<typeof mount>, testid: string): Promise<void> => {
    await wrapper.get(`[data-testid="${testid}"]`).trigger("click");
    await settle();
  };
  afterEach(async () => {
    await router.push("/terminals");
    officeMode.value = false;
  });

  it("lists the terminals and the collections as its places outside the office, with no Office among them", async () => {
    const wrapper = await mountAt("/terminals");
    expect(switchOf(wrapper)).toEqual(["Terminals", "Overview", "Collections"]);
    expect(wrapper.find('[data-testid="office-places"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("lists the office's own places in the office, in words, with the conversations as a menu beside them", async () => {
    const wrapper = await mountAt("/office");
    expect(placesOf(wrapper).map((text) => text.replace(/^[a-z_]+/, ""))).toEqual(["Documents", "Collections"]);
    expect(wrapper.find('[data-testid="office-place-chat"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="office-chats-btn"]').text()).toContain("Chats");
    // A conversation is what is on screen: neither place is lit, and the menu is.
    expect(litPlace(wrapper)).toEqual([]);
    expect(wrapper.get('[data-testid="office-chats-btn"]').attributes("aria-current")).toBe("page");
    expect(switchOf(wrapper)).toEqual([]);
    wrapper.unmount();
  });

  it("goes between the office's places, each lit while it is the one on screen, and stays in the office", async () => {
    const wrapper = await mountAt("/office");
    await press(wrapper, "office-place-documents");
    expect(router.currentRoute.value.name).toBe("officeDocuments");
    expect(litPlace(wrapper)).toEqual(["office-place-documents"]);
    await press(wrapper, "office-place-collections");
    expect(router.currentRoute.value.name).toBe("collections");
    expect(officeMode.value).toBe(true);
    expect(litPlace(wrapper)).toEqual(["office-place-collections"]);
    expect(placesOf(wrapper)).toHaveLength(2);
    expect(wrapper.get('[data-testid="office-chats-btn"]').attributes("aria-current")).toBeUndefined();
    wrapper.unmount();
  });

  // The doors to the developer's screens are the terminal mode's: the same Collections screen
  // reached from the office does not grow them.
  it("leaves the feeds, wiki and files doors out of the office's Collections, and offers them outside it", async () => {
    const wrapper = await mountAt("/office");
    await press(wrapper, "office-place-collections");
    expect(labelsOf(wrapper)).not.toContain("Wiki");
    expect(labelsOf(wrapper)).not.toContain("Files");
    wrapper.unmount();
    await router.push("/terminals");
    const outside = await mountAt("/collections");
    expect(labelsOf(outside)).toContain("Wiki");
    outside.unmount();
  });

  // The name is the mode's, and a view opened in the office keeps it (placeName.ts).
  it("is named MulmoOffice while the office is the mode, and MulmoTerminal otherwise", async () => {
    const wrapper = await mountAt("/terminals");
    const brand = wrapper.get('[data-testid="toolbar-brand"]');
    officeMode.value = false;
    await nextTick();
    expect(brand.text()).toBe("MulmoTerminal");
    officeMode.value = true;
    await nextTick();
    expect(brand.text()).toBe("MulmoOffice");
    officeMode.value = false;
    wrapper.unmount();
  });

  it("switches the mode from the name, and back, in place", async () => {
    const wrapper = await mountAt("/terminals");
    expect(wrapper.get('[data-testid="toolbar-mode-switch"]').attributes("aria-label")).toContain("MulmoOffice");
    await press(wrapper, "toolbar-mode-switch");
    // At the documents, every time: not at whichever conversation the grid holds, or a new one.
    expect(router.currentRoute.value.name).toBe("officeDocuments");
    expect(officeMode.value).toBe(true);
    expect(wrapper.get('[data-testid="toolbar-mode-switch"]').attributes("aria-label")).toContain("MulmoTerminal");
    await press(wrapper, "toolbar-mode-switch");
    expect(router.currentRoute.value.name).toBe("terminals");
    wrapper.unmount();
  });

  it("leaves the office from any of its places, a view opened in it included", async () => {
    const wrapper = await mountAt("/office");
    await press(wrapper, "office-place-collections");
    await press(wrapper, "toolbar-mode-switch");
    expect(router.currentRoute.value.name).toBe("terminals");
    expect(officeMode.value).toBe(false);
    wrapper.unmount();
  });

  it("offers the conversations from every place of the office, with no New chat button on the bar", async () => {
    const wrapper = await mountAt("/office");
    expect(wrapper.find('[data-testid="office-bar"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="office-new-chat-btn"]').exists()).toBe(false);
    expect(labelsOf(wrapper)).not.toContain("New terminal");
    await press(wrapper, "office-place-documents");
    expect(wrapper.find('[data-testid="office-chats-btn"]').exists()).toBe(true);
    await press(wrapper, "office-place-collections");
    expect(wrapper.find('[data-testid="office-chats-btn"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it("offers the grid's controls, and not the office's, on the grid", async () => {
    const wrapper = await mountAt("/terminals");
    expect(wrapper.find('[data-testid="office-bar"]').exists()).toBe(false);
    expect(labelsOf(wrapper)).toContain("New terminal");
    wrapper.unmount();
  });

  it("keeps the right end of the bar: help and settings are there in the office too", async () => {
    const wrapper = await mountAt("/office");
    expect(wrapper.find('[data-testid="toolbar-help"]').exists()).toBe(true);
    expect(pressed(wrapper, "Settings")).toBeDefined();
    wrapper.unmount();
  });
});
