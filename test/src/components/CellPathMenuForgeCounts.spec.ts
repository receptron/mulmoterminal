// The open issue / pull request counts beside a cell's path.
import { describe, it, expect, afterEach, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import { FORGE_COUNTS_CHECK_MS, forgetForgeCounts } from "../../../src/composables/useForgeCounts";
import { FORGE_COUNTS_POLL_MS } from "../../../common/forgeCounts";
import { isRecord } from "../../../common/isRecord";

const CellPathMenu = (await import("../../../src/components/CellPathMenu.vue")).default;

const GITHUB_FORGE = { host: "github.com", kind: "github", path: "o/r", webUrl: "https://github.com/o/r" };

const OTHER_FORGE = { host: "github.com", kind: "github", path: "o/other", webUrl: "https://github.com/o/other" };

interface FakeResponse {
  ok: boolean;
  json: () => Promise<unknown>;
}

interface Replies {
  forge: unknown;
  counts: unknown;
}

// The body of every /api/forge-counts request the stub answered, oldest first.
const countBodies: string[] = [];

function stubFetch({ forge, counts }: Replies) {
  countBodies.length = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit): Promise<FakeResponse> => {
    if (url.includes("/api/forge-counts")) countBodies.push(String(init?.body));
    if (url.includes("/api/git-remote")) return { ok: true, json: async () => ({ forge }) };
    if (url.includes("/api/forge-counts")) return { ok: true, json: async () => ({ counts, repo: isRecord(forge) ? forge.webUrl : null }) };
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const askedForCounts = (fetchMock: ReturnType<typeof stubFetch>) => fetchMock.mock.calls.some(([url]) => url.includes("/api/forge-counts"));

const countRequests = (fetchMock: ReturnType<typeof stubFetch>) => fetchMock.mock.calls.filter(([url]) => url.includes("/api/forge-counts")).length;

async function mountMenu(cwd = "/work/repo") {
  const w = mount(CellPathMenu, { props: { cwd, label: "repo", slotKey: null, layout: "lead" }, global: { plugins: [i18n] } });
  await flushPromises();
  return w;
}

afterEach(() => {
  forgetForgeCounts();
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
      url.includes("/api/git-remote") ? { ok: true, json: async () => ({ forge: OTHER_FORGE }) } : { ok: true, json: () => pending },
    );
    await w.setProps({ cwd: "/work/other" });
    await flushPromises();
    expect(w.find('[data-testid="cell-forge-count-issues"]').exists()).toBe(false);
    answer({ counts: { issues: 9, pullRequests: 4 }, repo: OTHER_FORGE.webUrl });
    await flushPromises();
    expect(w.find('[data-testid="cell-forge-count-issues"]').text()).toBe("9");
  });

  it("never pairs the next repository's counts with the previous repository's links", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 2, pullRequests: 1 } });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const w = await mountMenu();
    let resolveRemote: (body: unknown) => void = () => {};
    const remote = new Promise<unknown>((resolve) => (resolveRemote = resolve));
    fetchMock.mockImplementation(async (url: string): Promise<FakeResponse> =>
      url.includes("/api/git-remote")
        ? { ok: true, json: () => remote }
        : { ok: true, json: async () => ({ counts: { issues: 7, pullRequests: 5 }, repo: OTHER_FORGE.webUrl }) },
    );
    await w.setProps({ cwd: "/work/other" });
    await flushPromises();
    expect(w.find('[data-testid="cell-forge-count-pulls"]').exists()).toBe(false);
    resolveRemote({ forge: OTHER_FORGE });
    await flushPromises();
    await w.find('[data-testid="cell-forge-count-pulls"]').trigger("click");
    expect(open).toHaveBeenCalledWith("https://github.com/o/other/pulls", "_blank", "noopener,noreferrer");
  });

  it("asks once per repository however many cells and directories show it", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 1 } });
    await mountMenu();
    await mountMenu();
    await mountMenu("/work/repo-worktree");
    expect(countRequests(fetchMock)).toBe(1);
    fetchMock.mockImplementation(async (url: string): Promise<FakeResponse> => ({
      ok: true,
      json: async () => (url.includes("/api/git-remote") ? { forge: OTHER_FORGE } : { counts: { issues: 0, pullRequests: 0 }, repo: OTHER_FORGE.webUrl }),
    }));
    await mountMenu("/work/other");
    expect(countRequests(fetchMock)).toBe(2);
  });

  it("shows GitLab's counts with Material Symbols, not GitHub's glyphs", async () => {
    const gitlab = { host: "gitlab.com", kind: "gitlab", path: "g/p", webUrl: "https://gitlab.com/g/p" };
    stubFetch({ forge: gitlab, counts: { issues: 3, pullRequests: 2 } });
    const w = await mountMenu();
    const pulls = w.find('[data-testid="cell-forge-count-pulls"]');
    expect(pulls.find(".material-symbols-outlined").text()).toBe("merge");
    expect(pulls.find("svg").exists()).toBe(false);
    expect(pulls.attributes("aria-label")).toBe("Merge requests: 2 open");
  });
});

// #4104
describe("CellPathMenu: the last known counts", () => {
  type Reply = () => unknown;
  // Routes each endpoint to its own reply; a reply may be a promise the test settles later.
  function answerWith(fetchMock: ReturnType<typeof stubFetch>, replies: { remote: Reply; counts: Reply }) {
    fetchMock.mockImplementation(async (url: string): Promise<FakeResponse> => {
      if (url.includes("/api/git-remote")) return { ok: true, json: async () => replies.remote() };
      if (url.includes("/api/forge-counts")) return { ok: true, json: async () => replies.counts() };
      return { ok: false, json: async () => ({}) };
    });
  }
  function later() {
    let resolve: (body: unknown) => void = () => {};
    const promise = new Promise<unknown>((settle) => (resolve = settle));
    return { promise, resolve };
  }
  const never = () => new Promise(() => {});
  const issues = (w: Awaited<ReturnType<typeof mountMenu>>) => w.find('[data-testid="cell-forge-count-issues"]');
  const countsOf = (forge: { webUrl: string }, n: number) => ({ counts: { issues: n, pullRequests: 0 }, repo: forge.webUrl });

  // Mounts /work/repo as GITHUB_FORGE with 2 open issues, then moves the cell to a directory with no remote.
  async function seenThenLeft() {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 2, pullRequests: 1 } });
    const w = await mountMenu();
    answerWith(fetchMock, { remote: () => ({ forge: null }), counts: () => ({ counts: null, repo: null }) });
    await w.setProps({ cwd: "/work/plain" });
    await flushPromises();
    return { fetchMock, w };
  }

  async function backTo(w: Awaited<ReturnType<typeof mountMenu>>, cwd = "/work/repo") {
    await w.setProps({ cwd });
    await flushPromises();
  }

  it("shows a repository's remembered counts at once on coming back, then asks again", async () => {
    const { fetchMock, w } = await seenThenLeft();
    const fresh = later();
    answerWith(fetchMock, { remote: never, counts: () => fresh.promise });
    const asked = countRequests(fetchMock);
    await backTo(w);
    expect(issues(w).text()).toBe("2");
    expect(countRequests(fetchMock)).toBe(asked + 1);
    fresh.resolve(countsOf(GITHUB_FORGE, 5));
    await flushPromises();
    expect(issues(w).text()).toBe("5");
  });

  it("never shows counts counted for another repository beside the remembered links", async () => {
    const { fetchMock, w } = await seenThenLeft();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const remote = later();
    answerWith(fetchMock, { remote: () => remote.promise, counts: () => countsOf(OTHER_FORGE, 9) });
    await backTo(w);
    expect(issues(w).text()).toBe("2");
    remote.resolve({ forge: OTHER_FORGE });
    await flushPromises();
    expect(issues(w).text()).toBe("9");
    await issues(w).trigger("click");
    expect(open).toHaveBeenCalledWith("https://github.com/o/other/issues", "_blank", "noopener,noreferrer");
    answerWith(fetchMock, { remote: () => ({ forge: GITHUB_FORGE }), counts: never });
    expect(issues(await mountMenu("/work/repo-worktree")).text()).toBe("2");
  });

  it("does not remember an answer that lands after its repository was left", async () => {
    const { fetchMock, w } = await seenThenLeft();
    const counted = later();
    answerWith(fetchMock, { remote: () => ({ forge: GITHUB_FORGE }), counts: () => counted.promise });
    await backTo(w);
    answerWith(fetchMock, { remote: () => ({ forge: null }), counts: never });
    await backTo(w, "/work/plain");
    counted.resolve(countsOf(GITHUB_FORGE, 7));
    await flushPromises();
    answerWith(fetchMock, { remote: () => ({ forge: GITHUB_FORGE }), counts: never });
    expect(issues(await mountMenu()).text()).toBe("2");
  });

  it("keeps the remembered section and counts through a failed visit", async () => {
    const { fetchMock, w } = await seenThenLeft();
    fetchMock.mockImplementation(async (url: string): Promise<FakeResponse> => {
      if (url.includes("/api/forge-counts")) throw new Error("network down");
      return { ok: false, json: async () => ({}) };
    });
    await backTo(w);
    expect(issues(w).exists()).toBe(false);
    answerWith(fetchMock, { remote: never, counts: never });
    expect(issues(await mountMenu()).text()).toBe("2");
  });

  it("starts from the remembered counts in another directory of the same repository after every cell left", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 2, pullRequests: 1 } });
    (await mountMenu()).unmount();
    answerWith(fetchMock, { remote: () => ({ forge: GITHUB_FORGE }), counts: never });
    expect(issues(await mountMenu("/work/repo-worktree")).text()).toBe("2");
  });

  it("asks with a directory still showing the repository once the newest one leaves", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 0 } });
    const w = await mountMenu();
    (await mountMenu("/work/repo-worktree")).unmount();
    await w.setProps({ turnsEnded: 1 });
    await flushPromises();
    expect(countRequests(fetchMock)).toBe(2);
    expect(JSON.parse(countBodies.at(-1) ?? "{}")).toEqual({ path: "/work/repo" });
  });

  // Replies to /api/forge-counts by the directory asked about.
  function countsByDir(fetchMock: ReturnType<typeof stubFetch>, byDir: Record<string, unknown>) {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit): Promise<FakeResponse> => {
      if (url.includes("/api/git-remote")) return { ok: true, json: async () => ({ forge: GITHUB_FORGE }) };
      const body: unknown = JSON.parse(String(init?.body));
      const dir = isRecord(body) && typeof body.path === "string" ? body.path : "";
      if (url.includes("/api/forge-counts")) countBodies.push(String(init?.body));
      // A directory with no reply is refused, as the server refuses one that no longer exists.
      return dir in byDir ? { ok: true, json: async () => byDir[dir] } : { ok: false, json: async () => ({ error: "not found" }) };
    });
  }

  it("asks another directory of the repository when the one asked now counts for another", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 0 } });
    const w = await mountMenu();
    await mountMenu("/work/repo-worktree");
    countsByDir(fetchMock, { "/work/repo-worktree": countsOf(OTHER_FORGE, 9), "/work/repo": countsOf(GITHUB_FORGE, 4) });
    await w.setProps({ turnsEnded: 1 });
    await flushPromises();
    await w.setProps({ turnsEnded: 2 });
    await flushPromises();
    expect(countBodies.slice(-2).map((body) => JSON.parse(body).path)).toEqual(["/work/repo-worktree", "/work/repo"]);
    expect(issues(w).text()).toBe("4");
  });

  it("asks another directory at the next check, not a poll interval later, after counts for another repository", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 0 } });
      const w = await mountMenu();
      await mountMenu("/work/repo-worktree");
      countsByDir(fetchMock, { "/work/repo-worktree": countsOf(OTHER_FORGE, 9), "/work/repo": countsOf(GITHUB_FORGE, 4) });
      vi.advanceTimersByTime(FORGE_COUNTS_POLL_MS + FORGE_COUNTS_CHECK_MS);
      await flushPromises();
      vi.advanceTimersByTime(FORGE_COUNTS_CHECK_MS);
      await flushPromises();
      expect(countBodies.slice(-2).map((body) => JSON.parse(body).path)).toEqual(["/work/repo-worktree", "/work/repo"]);
      expect(issues(w).text()).toBe("4");
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks another directory of the repository when the one asked now is refused, however many cells show it", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 0 } });
    const w = await mountMenu();
    await mountMenu("/work/repo-worktree");
    await mountMenu("/work/repo-worktree");
    countsByDir(fetchMock, { "/work/repo": countsOf(GITHUB_FORGE, 4) });
    await w.setProps({ turnsEnded: 1 });
    await flushPromises();
    await w.setProps({ turnsEnded: 2 });
    await flushPromises();
    expect(countBodies.slice(-2).map((body) => JSON.parse(body).path)).toEqual(["/work/repo-worktree", "/work/repo"]);
    expect(issues(w).text()).toBe("4");
  });

  it("asks the corrected repository again when a turn ended while a remembered one was shown", async () => {
    const { fetchMock, w } = await seenThenLeft();
    answerWith(fetchMock, { remote: () => ({ forge: OTHER_FORGE }), counts: () => countsOf(OTHER_FORGE, 1) });
    const other = await mountMenu("/work/other");
    const remote = later();
    answerWith(fetchMock, { remote: () => remote.promise, counts: () => countsOf(OTHER_FORGE, 8) });
    await backTo(w);
    await w.setProps({ turnsEnded: 1 });
    await flushPromises();
    const asked = countRequests(fetchMock);
    remote.resolve({ forge: OTHER_FORGE });
    await flushPromises();
    expect(countRequests(fetchMock)).toBe(asked + 1);
    expect([issues(w).text(), issues(other).text()]).toEqual(["8", "8"]);
  });

  it("keeps a turn that ends in the same update as the move to a new directory", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 0 } });
    await mountMenu();
    answerWith(fetchMock, { remote: () => ({ forge: null }), counts: never });
    const other = await mountMenu("/work/plain");
    const remote = later();
    answerWith(fetchMock, { remote: () => remote.promise, counts: () => countsOf(GITHUB_FORGE, 3) });
    await other.setProps({ cwd: "/work/repo-worktree", turnsEnded: 1 });
    remote.resolve({ forge: GITHUB_FORGE });
    await flushPromises();
    expect(countRequests(fetchMock)).toBe(2);
    expect(issues(other).text()).toBe("3");
  });

  it("drops a turn's refresh when the cell leaves before its remote is resolved", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 0 } });
    await mountMenu();
    const remote = later();
    answerWith(fetchMock, { remote: () => remote.promise, counts: () => countsOf(GITHUB_FORGE, 3) });
    const other = await mountMenu("/work/repo-worktree");
    await other.setProps({ turnsEnded: 1 });
    answerWith(fetchMock, { remote: () => ({ forge: GITHUB_FORGE }), counts: () => countsOf(GITHUB_FORGE, 3) });
    await backTo(other, "/work/repo-other-worktree");
    expect(countRequests(fetchMock)).toBe(1);
  });

  it("carries a turn that ends while the remote is resolved to the repository's poll", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 0 } });
    await mountMenu();
    const remote = later();
    answerWith(fetchMock, { remote: () => remote.promise, counts: () => countsOf(GITHUB_FORGE, 3) });
    const other = await mountMenu("/work/repo-worktree");
    await other.setProps({ turnsEnded: 1 });
    remote.resolve({ forge: GITHUB_FORGE });
    await flushPromises();
    expect(countRequests(fetchMock)).toBe(2);
    expect(issues(other).text()).toBe("3");
  });

  it("does not let a retired poll's late answer replace the counts of the poll that replaced it", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 2, pullRequests: 1 } });
    const w = await mountMenu();
    const answers: ((body: unknown) => void)[] = [];
    answerWith(fetchMock, { remote: () => ({ forge: GITHUB_FORGE }), counts: () => new Promise((resolve) => answers.push(resolve)) });
    await w.setProps({ turnsEnded: 1 });
    await backTo(w, "/work/plain-dir");
    await backTo(w);
    answers[answers.length - 1]?.(countsOf(GITHUB_FORGE, 5));
    answers[0]?.(countsOf(GITHUB_FORGE, 7));
    await flushPromises();
    expect(issues(w).text()).toBe("5");
    w.unmount();
    answerWith(fetchMock, { remote: never, counts: never });
    expect(issues(await mountMenu()).text()).toBe("5");
  });

  it("remembers a directory's newest remote, not an older lookup that finished last", async () => {
    const { fetchMock, w } = await seenThenLeft();
    const remotes: ((body: unknown) => void)[] = [];
    answerWith(fetchMock, { remote: () => new Promise((resolve) => remotes.push(resolve)), counts: never });
    await backTo(w);
    await backTo(w, "/work/plain");
    await backTo(w);
    remotes[2]?.({ forge: GITHUB_FORGE });
    remotes[0]?.({ forge: OTHER_FORGE });
    await flushPromises();
    answerWith(fetchMock, { remote: never, counts: never });
    expect(issues(await mountMenu()).text()).toBe("2");
  });

  it("asks again each time a turn ends, and once more when one ends during a lookup", async () => {
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 0 } });
    const w = await mountMenu();
    const out = later();
    answerWith(fetchMock, { remote: () => ({ forge: GITHUB_FORGE }), counts: () => out.promise });
    await w.setProps({ turnsEnded: 1 });
    await w.setProps({ turnsEnded: 2 });
    expect(countRequests(fetchMock)).toBe(2);
    answerWith(fetchMock, { remote: () => ({ forge: GITHUB_FORGE }), counts: () => countsOf(GITHUB_FORGE, 4) });
    out.resolve(countsOf(GITHUB_FORGE, 3));
    await flushPromises();
    expect(countRequests(fetchMock)).toBe(3);
    expect(issues(w).text()).toBe("4");
  });
});

describe("CellPathMenu: when the counts are asked again", () => {
  afterEach(() => vi.useRealTimers());

  const advance = async (ms: number) => {
    vi.advanceTimersByTime(ms);
    await flushPromises();
  };

  it("asks again once the answer is a poll interval old, and not before", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 1 } });
    await mountMenu();
    await advance(FORGE_COUNTS_POLL_MS - FORGE_COUNTS_CHECK_MS);
    expect(countRequests(fetchMock)).toBe(1);
    await advance(2 * FORGE_COUNTS_CHECK_MS);
    expect(countRequests(fetchMock)).toBe(2);
  });

  it("hides the counts when a later lookup fails, and shows them again when one succeeds", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 1 } });
    const w = await mountMenu();
    expect(w.find('[data-testid="cell-forge-count-issues"]').text()).toBe("1");
    fetchMock.mockImplementation(async (url: string): Promise<FakeResponse> => {
      if (url.includes("/api/git-remote")) return { ok: true, json: async () => ({ forge: GITHUB_FORGE }) };
      throw new Error("network down");
    });
    await advance(FORGE_COUNTS_POLL_MS + FORGE_COUNTS_CHECK_MS);
    expect(w.find('[data-testid="cell-forge-count-issues"]').exists()).toBe(false);
    fetchMock.mockImplementation(async (url: string): Promise<FakeResponse> => ({
      ok: true,
      json: async () => (url.includes("/api/git-remote") ? { forge: GITHUB_FORGE } : { counts: { issues: 6, pullRequests: 0 }, repo: GITHUB_FORGE.webUrl }),
    }));
    await advance(FORGE_COUNTS_POLL_MS + FORGE_COUNTS_CHECK_MS);
    expect(w.find('[data-testid="cell-forge-count-issues"]').text()).toBe("6");
  });

  it("stops asking once no cell shows the repository", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const fetchMock = stubFetch({ forge: GITHUB_FORGE, counts: { issues: 1, pullRequests: 1 } });
    const w = await mountMenu();
    w.unmount();
    await advance(3 * FORGE_COUNTS_POLL_MS);
    expect(countRequests(fetchMock)).toBe(1);
  });
});
