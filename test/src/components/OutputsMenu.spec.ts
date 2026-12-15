// The header's Outputs menu (#4052): shown for a directory that declared result folders, listing
// their newest files, opening a pick the way a terminal path click opens, re-read when a turn ends,
// and marking files that arrived since the person last looked.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";

const opened: { path: string; cwd: string; session: string | null }[] = [];
vi.mock("../../../src/composables/openFileAsClicked", () => ({
  openFileAsClicked: (path: string, cwd: string, click: { session: string | null }) => opened.push({ path, cwd, session: click.session }),
}));

const dirConfigHandlers: ((data: unknown) => void)[] = [];
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, callback: (data: unknown) => void) => {
      if (channel === "dir-config") dirConfigHandlers.push(callback);
      return () => {
        dirConfigHandlers.splice(dirConfigHandlers.indexOf(callback), 1);
      };
    },
    onReconnect: () => () => {},
  }),
}));

const OutputsMenu = (await import("../../../src/components/OutputsMenu.vue")).default;

const INLINE_TELEPORT = { stubs: { teleport: true } };
const WS = "/work/ws";

type Body = { declared: boolean; files: { path: string; mtimeMs: number }[] };
const answers = new Map<string, Body>();
const asked: string[] = [];
const askedPaths: string[] = [];

const fetchStub = vi.fn(async (input: string) => {
  const url = new URL(input, "https://x");
  const cwd = url.searchParams.get("cwd") ?? "";
  asked.push(cwd);
  askedPaths.push(url.pathname);
  const body = answers.get(cwd) ?? { declared: false, files: [] };
  return new Response(JSON.stringify({ cwd, ...body }), { status: 200, headers: { "content-type": "application/json" } });
});

const mountMenu = async (props: { cwd: string | null; session?: string | null; attention?: "working" | "idle" | null; seen?: number | null } = { cwd: WS }) => {
  const w = mount(OutputsMenu, { props: { session: "s-1", ...props }, global: INLINE_TELEPORT });
  await flushPromises();
  return w;
};

const items = (w: Awaited<ReturnType<typeof mountMenu>>) => w.findAll('[data-testid="outputs-menu-item"]');
const openMenu = async (w: Awaited<ReturnType<typeof mountMenu>>) => {
  await w.find('[data-testid="outputs-menu-btn"]').trigger("click");
  await flushPromises();
};

beforeEach(() => {
  answers.clear();
  asked.length = 0;
  askedPaths.length = 0;
  opened.length = 0;
  vi.stubGlobal("fetch", fetchStub);
});
afterEach(() => vi.unstubAllGlobals());

describe("OutputsMenu", () => {
  it("is absent for a directory that declared no output folder", async () => {
    const w = await mountMenu();
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(false);
  });

  it("is absent with no directory, and asks nothing", async () => {
    const w = await mountMenu({ cwd: null });
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(false);
    expect(asked).toEqual([]);
  });

  it("is shown for a declared folder that is still empty, and says so", async () => {
    answers.set(WS, { declared: true, files: [] });
    const w = await mountMenu();
    await openMenu(w);
    expect(w.find('[data-testid="outputs-menu-none"]').exists()).toBe(true);
  });

  // A kind the pane cannot show is still listed: picking it goes where a click on the path would.
  it("lists the files newest first with their folder, whatever their kind, and opens the picked one for this cell", async () => {
    answers.set(WS, {
      declared: true,
      files: [
        { path: `${WS}/out/b.mp4`, mtimeMs: 3 },
        { path: `${WS}/out/a.html`, mtimeMs: 2 },
        { path: `${WS}/out/yarn.lock`, mtimeMs: 1 },
      ],
    });
    const w = await mountMenu();
    await openMenu(w);
    expect(items(w).map((item) => item.text())).toEqual([
      expect.stringContaining("b.mp4"),
      expect.stringContaining("a.html"),
      expect.stringContaining("yarn.lock"),
    ]);
    expect(items(w)[0]?.text()).toContain("out");
    await items(w)[1]?.trigger("click");
    expect(opened).toEqual([{ path: `${WS}/out/a.html`, cwd: WS, session: "s-1" }]);
    await openMenu(w);
    await items(w)[2]?.trigger("click");
    expect(opened.at(-1)).toEqual({ path: `${WS}/out/yarn.lock`, cwd: WS, session: "s-1" });
  });

  it("reads the folders again when the menu opens", async () => {
    answers.set(WS, { declared: true, files: [] });
    const w = await mountMenu();
    const before = asked.length;
    await openMenu(w);
    expect(asked).toHaveLength(before + 1);
  });

  it("reads the folders again when the cell's turn ends, not while it runs", async () => {
    answers.set(WS, { declared: true, files: [] });
    const w = await mountMenu({ cwd: WS, attention: "idle" });
    const before = asked.length;
    await w.setProps({ attention: "working" });
    await flushPromises();
    expect(asked).toHaveLength(before);
    await w.setProps({ attention: "idle" });
    await flushPromises();
    expect(asked).toHaveLength(before + 1);
  });

  it("marks a file that arrived after the first read, and clears the mark once the menu is opened", async () => {
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 1 }] });
    const w = await mountMenu({ cwd: WS, attention: "working" });
    expect(w.find('[data-testid="outputs-menu-unseen"]').exists()).toBe(false);
    answers.set(WS, {
      declared: true,
      files: [
        { path: `${WS}/out/b.mp4`, mtimeMs: 5 },
        { path: `${WS}/out/a.mp4`, mtimeMs: 1 },
      ],
    });
    await w.setProps({ attention: "idle" });
    await flushPromises();
    expect(w.find('[data-testid="outputs-menu-unseen"]').exists()).toBe(true);
    await openMenu(w);
    expect(w.find('[data-testid="outputs-menu-unseen"]').exists()).toBe(false);
  });

  it("counts what the opening re-read brings as seen", async () => {
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 1 }] });
    const w = await mountMenu();
    answers.set(WS, {
      declared: true,
      files: [
        { path: `${WS}/out/b.mp4`, mtimeMs: 5 },
        { path: `${WS}/out/a.mp4`, mtimeMs: 1 },
      ],
    });
    await openMenu(w);
    expect(items(w)).toHaveLength(2);
    expect(w.find('[data-testid="outputs-menu-unseen"]').exists()).toBe(false);
  });

  it("never offers one project's files under another's directory", async () => {
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 1 }] });
    const w = await mountMenu();
    const held: { release?: () => void } = {};
    fetchStub.mockImplementationOnce(
      async () =>
        new Promise<Response>((resolve) => {
          held.release = () => resolve(new Response(JSON.stringify({ declared: true, files: [] }), { status: 200 }));
        }),
    );
    await w.setProps({ cwd: "/work/other" });
    await flushPromises();
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(false);
    held.release?.();
  });

  it("drops an answer that arrives after a newer one", async () => {
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/new.mp4`, mtimeMs: 9 }] });
    const w = await mountMenu({ cwd: WS, attention: "working" });
    const held: { release?: () => void } = {};
    fetchStub.mockImplementationOnce(
      async () =>
        new Promise<Response>((resolve) => {
          held.release = () => resolve(new Response(JSON.stringify({ declared: true, files: [{ path: `${WS}/out/old.mp4`, mtimeMs: 1 }] }), { status: 200 }));
        }),
    );
    await w.setProps({ attention: "idle" });
    await openMenu(w);
    held.release?.();
    await flushPromises();
    expect(items(w).map((item) => item.text())).toEqual([expect.stringContaining("new.mp4")]);
  });

  it("shows nothing when the first answer fails", async () => {
    fetchStub.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    answers.set(WS, { declared: true, files: [] });
    const w = await mountMenu();
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(false);
  });

  // A shell has no turn end: the button is its only way to ask again once the server is back.
  it("keeps the last list when a re-read fails, so the next open retries", async () => {
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 1 }] });
    const w = await mountMenu();
    fetchStub.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    await openMenu(w);
    expect(items(w)).toHaveLength(1);
    await openMenu(w);
    answers.set(WS, {
      declared: true,
      files: [
        { path: `${WS}/out/b.mp4`, mtimeMs: 2 },
        { path: `${WS}/out/a.mp4`, mtimeMs: 1 },
      ],
    });
    await openMenu(w);
    expect(items(w)).toHaveLength(2);
  });

  it("does not take an unreadable 200 as the first answer", async () => {
    fetchStub.mockImplementationOnce(async () => new Response('{"declared":tr', { status: 200 }));
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 5 }] });
    const w = await mountMenu({ cwd: WS, attention: "idle" });
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(false);
    await w.setProps({ attention: "working" });
    await w.setProps({ attention: "idle" });
    await flushPromises();
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(true);
    expect(w.find('[data-testid="outputs-menu-unseen"]').exists()).toBe(false);
  });

  it("takes focus into an empty menu, and Tab closes it", async () => {
    answers.set(WS, { declared: true, files: [] });
    const w = mount(OutputsMenu, { props: { cwd: WS, session: "s-1" }, global: INLINE_TELEPORT, attachTo: document.body });
    await flushPromises();
    await openMenu(w);
    const none = w.find('[data-testid="outputs-menu-none"]');
    expect(document.activeElement).toBe(none.element);
    await w.find('[data-testid="outputs-menu"]').trigger("keydown", { key: "Tab" });
    expect(w.find('[data-testid="outputs-menu"]').exists()).toBe(false);
    w.unmount();
  });

  it("keeps the seen mark its owner holds across an unmount, and counts what arrived meanwhile", async () => {
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 1 }] });
    const first = await mountMenu();
    const kept = first.emitted<[number | null]>("update:seen")?.at(-1)?.[0] ?? null;
    expect(kept).toBe(1);
    first.unmount();
    answers.set(WS, {
      declared: true,
      files: [
        { path: `${WS}/out/b.mp4`, mtimeMs: 5 },
        { path: `${WS}/out/a.mp4`, mtimeMs: 1 },
      ],
    });
    const again = await mountMenu({ cwd: WS, seen: kept });
    expect(again.find('[data-testid="outputs-menu-unseen"]').exists()).toBe(true);
  });

  it("asks the outputs route for the cell's own directory", async () => {
    await mountMenu();
    expect(askedPaths).toEqual(["/api/outputs"]);
    expect(asked).toEqual([WS]);
  });

  const withFiles = (...times: number[]): Body => ({ declared: true, files: times.map((mtimeMs) => ({ path: `${WS}/out/${mtimeMs}.mp4`, mtimeMs })) });
  const dot = (w: Awaited<ReturnType<typeof mountMenu>>) => w.find('[data-testid="outputs-menu-unseen"]').exists();
  const endTurn = async (w: Awaited<ReturnType<typeof mountMenu>>) => {
    await w.setProps({ attention: "working" });
    await w.setProps({ attention: "idle" });
    await flushPromises();
  };

  it("closing the menu reads nothing and marks nothing seen", async () => {
    answers.set(WS, withFiles(1));
    const w = await mountMenu({ cwd: WS, attention: "idle" });
    await openMenu(w);
    answers.set(WS, withFiles(1, 5));
    const before = asked.length;
    await openMenu(w);
    expect(asked).toHaveLength(before);
    await endTurn(w);
    expect(dot(w)).toBe(true);
  });

  it("counts a file a turn end brings while the menu is open as seen", async () => {
    answers.set(WS, withFiles(1));
    const w = await mountMenu({ cwd: WS, attention: "idle" });
    await openMenu(w);
    answers.set(WS, withFiles(1, 5));
    await endTurn(w);
    expect(items(w)).toHaveLength(2);
    await openMenu(w);
    expect(dot(w)).toBe(false);
  });

  it("does not take a failed first answer as the baseline", async () => {
    fetchStub.mockImplementationOnce(async () => new Response("no", { status: 500 }));
    answers.set(WS, withFiles(5));
    const w = await mountMenu({ cwd: WS, attention: "idle" });
    await endTurn(w);
    expect(items(w)).toHaveLength(0);
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(true);
    expect(dot(w)).toBe(false);
  });

  it("an answer for the directory it left marks nothing seen in the new one", async () => {
    const OTHER = "/work/other";
    answers.set(WS, withFiles(1));
    const w = await mountMenu({ cwd: WS, attention: "idle" });
    const held: { release?: () => void } = {};
    fetchStub.mockImplementationOnce(
      async () =>
        new Promise<Response>((resolve) => {
          held.release = () => resolve(new Response(JSON.stringify(withFiles(1)), { status: 200 }));
        }),
    );
    await openMenu(w);
    answers.set(OTHER, { declared: true, files: [{ path: `${OTHER}/out/a.mp4`, mtimeMs: 1 }] });
    await w.setProps({ cwd: OTHER });
    await flushPromises();
    answers.set(OTHER, {
      declared: true,
      files: [
        { path: `${OTHER}/out/b.mp4`, mtimeMs: 5 },
        { path: `${OTHER}/out/a.mp4`, mtimeMs: 1 },
      ],
    });
    await endTurn(w);
    expect(dot(w)).toBe(true);
    held.release?.();
    await flushPromises();
    expect(dot(w)).toBe(true);
  });

  it("reads again when this directory's settings change, and only this directory's", async () => {
    const w = await mountMenu();
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(false);
    answers.set(WS, { declared: true, files: [] });
    dirConfigHandlers.forEach((handler) => handler({ cwd: "/work/other" }));
    await flushPromises();
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(false);
    dirConfigHandlers.forEach((handler) => handler({ cwd: WS }));
    await flushPromises();
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(true);
    w.unmount();
    expect(dirConfigHandlers).toHaveLength(0);
  });

  it("moves focus to the first row when rows arrive in a menu that opened empty", async () => {
    answers.set(WS, { declared: true, files: [] });
    const w = mount(OutputsMenu, { props: { cwd: WS, session: "s-1" }, global: INLINE_TELEPORT, attachTo: document.body });
    await flushPromises();
    answers.set(WS, withFiles(3, 2));
    await openMenu(w);
    expect(items(w)).toHaveLength(2);
    expect(document.activeElement).toBe(items(w)[0]?.element);
    w.unmount();
  });

  it("names the open menu for assistive technology", async () => {
    answers.set(WS, { declared: true, files: [] });
    const w = await mountMenu();
    await openMenu(w);
    expect(w.find('[data-testid="outputs-menu"]').attributes("aria-label")).toBe("Outputs");
    expect(w.find('[data-testid="outputs-menu-btn"]').attributes("aria-label")).toBe("Outputs");
  });

  it("says in the button's name that there is something new, and stops once seen", async () => {
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 1 }] });
    const w = await mountMenu({ cwd: WS, attention: "idle" });
    const name = () => w.find('[data-testid="outputs-menu-btn"]').attributes("aria-label");
    expect(name()).toBe("Outputs");
    answers.set(WS, { declared: true, files: [{ path: `${WS}/out/b.mp4`, mtimeMs: 5 }] });
    await w.setProps({ attention: "working" });
    await w.setProps({ attention: "idle" });
    await flushPromises();
    expect(name()).toContain("Outputs");
    expect(name()).not.toBe("Outputs");
    expect(w.find('[data-testid="outputs-menu-unseen"]').attributes("aria-hidden")).toBe("true");
    await openMenu(w);
    expect(name()).toBe("Outputs");
  });

  // The panel scrolls its own list, and focus moves without scrolling: the focused row is the one Enter picks.
  it("keeps the focused row in sight as the keys move through a long list", async () => {
    const seen: Element[] = [];
    const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this);
    };
    answers.set(WS, { declared: true, files: Array.from({ length: 30 }, (_, i) => ({ path: `${WS}/out/${i}.mp4`, mtimeMs: 100 - i })) });
    const w = mount(OutputsMenu, { props: { cwd: WS, session: "s-1" }, global: INLINE_TELEPORT, attachTo: document.body });
    await flushPromises();
    await openMenu(w);
    seen.length = 0;
    await w.find('[data-testid="outputs-menu"]').trigger("keydown", { key: "End" });
    expect(document.activeElement).toBe(items(w).at(-1)?.element);
    expect(seen.at(-1)).toBe(items(w).at(-1)?.element);
    w.unmount();
    if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });
});
