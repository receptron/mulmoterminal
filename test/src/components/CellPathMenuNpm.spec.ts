// The npm package link beside a cell's path (#4030).
import { describe, it, expect, afterEach, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import { forgetForgeCounts } from "../../../src/composables/useForgeCounts";

const CellPathMenu = (await import("../../../src/components/CellPathMenu.vue")).default;

const PKG = { name: "@s/p", url: "https://www.npmjs.com/package/@s/p" };

interface FakeResponse {
  ok: boolean;
  json: () => Promise<unknown>;
}

function stubFetch(npm: (body: { path: string }) => Promise<unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit): Promise<FakeResponse> => {
    if (url.includes("/api/npm-package")) {
      const body: unknown = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
      return { ok: true, json: async () => ({ npm: await npm(body as { path: string }) }) };
    }
    if (url.includes("/api/git-remote")) return { ok: true, json: async () => ({ forge: null }) };
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function mountMenu(cwd: string | null = "/work/repo") {
  const w = mount(CellPathMenu, { props: { cwd, label: "repo", slotKey: null, layout: "lead" }, global: { plugins: [i18n] } });
  await flushPromises();
  return w;
}

const chip = (w: Awaited<ReturnType<typeof mountMenu>>) => w.find('[data-testid="cell-npm-package"]');

afterEach(() => {
  forgetForgeCounts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CellPathMenu: npm package link", () => {
  it("shows the npm logo for a published package and opens its page", async () => {
    stubFetch(async () => PKG);
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const w = await mountMenu();
    expect(chip(w).find("svg[data-npm-icon]").exists()).toBe(true);
    expect(chip(w).attributes("aria-label")).toBe("Open @s/p on npm");
    await chip(w).trigger("click");
    expect(open).toHaveBeenCalledWith(PKG.url, "_blank", "noopener,noreferrer");
  });

  it("shows nothing when the server finds no package, even without a forge remote", async () => {
    stubFetch(async () => null);
    expect(chip(await mountMenu()).exists()).toBe(false);
  });

  it.each([
    ["a url off npmjs.com", { name: "p", url: "https://evil.example/p" }],
    ["no url", { name: "p" }],
    ["a non-object", "p"],
  ])("ignores an answer with %s", async (_label, npm) => {
    stubFetch(async () => npm);
    expect(chip(await mountMenu()).exists()).toBe(false);
  });

  it("POSTs the directory as JSON once on mount and once per change of directory, never polling", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "setTimeout", "Date"] });
    try {
      const fetchMock = stubFetch(async () => PKG);
      const npmCalls = () => fetchMock.mock.calls.filter(([url]) => url.includes("/api/npm-package"));
      const w = await mountMenu();
      await w.setProps({ cwd: "/work/other" });
      await flushPromises();
      await w.setProps({ label: "renamed" });
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      await flushPromises();
      expect(
        npmCalls().map(([url, init]) => [
          url,
          init?.method,
          new Headers(init?.headers).get("content-type"),
          JSON.parse(typeof init?.body === "string" ? init.body : "{}"),
        ]),
      ).toEqual([
        ["/api/npm-package", "POST", "application/json", { path: "/work/repo" }],
        ["/api/npm-package", "POST", "application/json", { path: "/work/other" }],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not ask without a directory", async () => {
    const fetchMock = stubFetch(async () => PKG);
    await mountMenu(null);
    expect(fetchMock.mock.calls.some(([url]) => url.includes("/api/npm-package"))).toBe(false);
  });

  it("never shows the previous directory's package while the next one is asked", async () => {
    let answer: (npm: unknown) => void = () => {};
    stubFetch(async ({ path }) => (path === "/work/repo" ? PKG : new Promise((resolve) => (answer = resolve))));
    const w = await mountMenu();
    expect(chip(w).exists()).toBe(true);
    await w.setProps({ cwd: "/work/other" });
    await flushPromises();
    expect(chip(w).exists()).toBe(false);
    answer({ name: "other", url: "https://www.npmjs.com/package/other" });
    await flushPromises();
    expect(chip(w).attributes("aria-label")).toBe("Open other on npm");
  });

  it("shows a directory's remembered package at once on coming back, and asks again (#4104)", async () => {
    let answerAgain: (npm: unknown) => void = () => {};
    let first = true;
    const fetchMock = stubFetch(async ({ path }) => {
      if (path !== "/work/repo") return null;
      if (first) {
        first = false;
        return PKG;
      }
      return new Promise((resolve) => (answerAgain = resolve));
    });
    const w = await mountMenu();
    await w.setProps({ cwd: "/work/plain" });
    await flushPromises();
    await w.setProps({ cwd: "/work/repo" });
    await flushPromises();
    expect(chip(w).attributes("aria-label")).toBe("Open @s/p on npm");
    expect(fetchMock.mock.calls.filter(([url]) => url.includes("/api/npm-package"))).toHaveLength(3);
    answerAgain(null);
    await flushPromises();
    expect(chip(w).exists()).toBe(false);
  });

  it("keeps the remembered package through a failed lookup, showing nothing while it fails (#4104)", async () => {
    let failing = false;
    stubFetch(async () => {
      if (failing) throw new Error("registry down");
      return PKG;
    });
    const w = await mountMenu();
    await w.setProps({ cwd: "/work/plain" });
    await flushPromises();
    failing = true;
    await w.setProps({ cwd: "/work/repo" });
    await flushPromises();
    expect(chip(w).exists()).toBe(false);
    stubFetch(() => new Promise(() => {}));
    expect(chip(await mountMenu()).attributes("aria-label")).toBe("Open @s/p on npm");
  });

  it("does not let an older lookup finishing last replace the newer remembered package (#4104)", async () => {
    const answers: ((npm: unknown) => void)[] = [];
    stubFetch(({ path }) => (path === "/work/repo" ? new Promise((resolve) => answers.push(resolve)) : Promise.resolve(null)));
    const w = await mountMenu();
    await w.setProps({ cwd: "/work/plain" });
    await flushPromises();
    await w.setProps({ cwd: "/work/repo" });
    await flushPromises();
    answers[1]?.({ name: "new", url: "https://www.npmjs.com/package/new" });
    answers[0]?.({ name: "old", url: "https://www.npmjs.com/package/old" });
    await flushPromises();
    stubFetch(() => new Promise(() => {}));
    expect(chip(await mountMenu()).attributes("aria-label")).toBe("Open new on npm");
  });

  it("drops a late answer for a directory the cell has left", async () => {
    let answerFirst: (npm: unknown) => void = () => {};
    stubFetch(async ({ path }) => (path === "/work/repo" ? new Promise((resolve) => (answerFirst = resolve)) : null));
    const w = await mountMenu();
    await w.setProps({ cwd: "/work/plain" });
    await flushPromises();
    answerFirst(PKG);
    await flushPromises();
    expect(chip(w).exists()).toBe(false);
  });
});
