// The open issue / pull request counts beside a cell's path.
import { describe, it, expect, afterEach, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";

const CellPathMenu = (await import("../../../src/components/CellPathMenu.vue")).default;

const GITHUB_FORGE = { host: "github.com", kind: "github", path: "o/r", webUrl: "https://github.com/o/r" };

interface Replies {
  forge: unknown;
  counts: unknown;
}

function stubFetch({ forge, counts }: Replies) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes("/api/git-remote")) return { ok: true, json: async () => ({ forge }) };
    if (url.includes("/api/forge-counts")) return { ok: true, json: async () => ({ counts }) };
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const askedForCounts = (fetchMock: ReturnType<typeof stubFetch>) => fetchMock.mock.calls.some(([url]) => url.includes("/api/forge-counts"));

async function mountMenu() {
  const w = mount(CellPathMenu, { props: { cwd: "/work/repo", label: "repo", slotKey: null, layout: "lead" }, global: { plugins: [i18n] } });
  await flushPromises();
  return w;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CellPathMenu: open issue / PR counts", () => {
  it("shows both counts beside the path, each opening its page", async () => {
    stubFetch({ forge: GITHUB_FORGE, counts: { issues: 3, pullRequests: 0 } });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const w = await mountMenu();
    const issues = w.find('[data-testid="cell-forge-count-issues"]');
    const pulls = w.find('[data-testid="cell-forge-count-pulls"]');
    expect(issues.text()).toBe("3");
    expect(pulls.text()).toBe("0");
    expect(issues.attributes("aria-label")).toBe("Issues: 3 open");
    await pulls.trigger("click");
    expect(open).toHaveBeenCalledWith("https://github.com/o/r/pulls", "_blank", "noopener,noreferrer");
    expect(w.find('[data-testid="cell-path-menu"]').exists()).toBe(false);
  });

  it("never asks for counts when the directory has no forge remote", async () => {
    const fetchMock = stubFetch({ forge: null, counts: { issues: 1, pullRequests: 1 } });
    const w = await mountMenu();
    expect(askedForCounts(fetchMock)).toBe(false);
    expect(w.find('[data-testid="cell-forge-count-issues"]').exists()).toBe(false);
  });

  it("shows nothing when the server has no counts", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: null });
    const w = await mountMenu();
    expect(askedForCounts(fetchMock)).toBe(true);
    expect(w.find('[data-testid="cell-forge-count-issues"]').exists()).toBe(false);
    expect(w.find('[data-testid="cell-forge-count-pulls"]').exists()).toBe(false);
  });

  it("drops the counts when the cell moves to a directory with no remote", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 2, pullRequests: 1 } });
    const w = await mountMenu();
    expect(w.find('[data-testid="cell-forge-count-issues"]').exists()).toBe(true);
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => (url.includes("/api/git-remote") ? { forge: null } : { counts: null }),
    }));
    await w.setProps({ cwd: "/work/plain" });
    await flushPromises();
    expect(w.find('[data-testid="cell-forge-count-issues"]').exists()).toBe(false);
  });

  it("does not show the previous repository's counts while the next one is being asked", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 2, pullRequests: 1 } });
    const w = await mountMenu();
    let answer: (body: unknown) => void = () => {};
    const pending = new Promise<unknown>((resolve) => (answer = resolve));
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/api/git-remote") ? { ok: true, json: async () => ({ forge: GITHUB_FORGE }) } : { ok: true, json: () => pending },
    );
    await w.setProps({ cwd: "/work/other" });
    await flushPromises();
    expect(w.find('[data-testid="cell-forge-count-issues"]').exists()).toBe(false);
    answer({ counts: { issues: 9, pullRequests: 4 } });
    await flushPromises();
    expect(w.find('[data-testid="cell-forge-count-issues"]').text()).toBe("9");
  });
});
