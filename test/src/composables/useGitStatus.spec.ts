import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, ref, h, nextTick } from "vue";
import { mount, flushPromises } from "@vue/test-utils";

import { useGitStatus } from "../../../src/composables/useGitStatus";
import type { GitStatus } from "../../../common/gitStatus";

const REPO: GitStatus = { repo: true, branch: "main", detached: false, dirty: 2, ahead: 0, behind: 0, upstream: true };

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function mountGit(initialCwd: string | null) {
  const cwd = ref<string | null>(initialCwd);
  let status!: ReturnType<typeof useGitStatus>["status"];
  const wrapper = mount(
    defineComponent({
      setup() {
        status = useGitStatus(cwd).status;
        return () => h("div");
      },
    }),
  );
  return { wrapper, cwd, get: () => status.value };
}

afterEach(() => vi.unstubAllGlobals());

// Shared by the poll-stacking and forced-refresh blocks below: both mount the composable and
// need its `refresh`, and both stub a fetch that never answers so every call stays in flight.
function mountGitApi(initialCwd: string | null) {
  const cwd = ref<string | null>(initialCwd);
  let api!: ReturnType<typeof useGitStatus>;
  mount(
    defineComponent({
      setup() {
        api = useGitStatus(cwd);
        return () => h("div");
      },
    }),
  );
  return { cwd, refresh: () => api.refresh() };
}

/** A fetch that never answers, so every call stays in flight for the whole test. */
function stubHangingFetch() {
  const fetchMock = vi.fn(() => new Promise<never>(() => {}));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Structural rather than tied to one stub's return type: both stubs are read through it. */
const urlOf = (mock: { mock: { calls: unknown[][] } }, call: number): string => String(mock.mock.calls[call]?.[0] ?? "");

describe("useGitStatus", () => {
  it("applies the fetched status for the current dir", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => REPO })),
    );
    const { get } = mountGit("/repo");
    await flushPromises();
    expect(get()).toEqual(REPO);
  });

  // The #620 shape, on the dir→null edge: a launcher/command cell has no dir, and switching
  // to it while a status fetch for the previous dir is still out must not let that late
  // response repaint the old branch chip. The token has to advance on the null branch too.
  it("drops an in-flight response for a dir the cell has since left", async () => {
    const gate = deferred<boolean>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await gate.promise;
        return { ok: true, json: async () => REPO };
      }),
    );
    const { cwd, get } = mountGit("/repo"); // mount starts the /repo fetch, held on the gate

    cwd.value = null; // switch to a dir-less cell: status clears synchronously
    await nextTick();
    await flushPromises();
    expect(get()).toBeNull();

    gate.resolve(true); // the stale /repo response finally lands
    await flushPromises();
    expect(get()).toBeNull(); // and must be ignored, not revive the old branch
  });
});

// #4104. A switch shows the new directory's last known status at once, and never the previous one's.
describe("useGitStatus — the last known status per directory", () => {
  const OTHER: GitStatus = { ...REPO, branch: "feature", dirty: 0 };

  function stubByDir(answers: Record<string, Promise<GitStatus>>) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const dir = Object.keys(answers).find((key) => url.includes(encodeURIComponent(key)));
        const body = dir ? await answers[dir] : null;
        return { ok: true, json: async () => body };
      }),
    );
  }

  it("shows nothing for a directory never read, not the previous directory's branch", async () => {
    const pending = deferred<GitStatus>();
    stubByDir({ "/repo": Promise.resolve(REPO), "/other": pending.promise });
    const { cwd, get } = mountGit("/repo");
    await flushPromises();
    cwd.value = "/other";
    await nextTick();
    expect(get()).toBeNull();
    pending.resolve(OTHER);
    await flushPromises();
    expect(get()).toEqual(OTHER);
  });

  it("shows a directory's remembered status at once on coming back, then the new answer", async () => {
    const again = deferred<GitStatus>();
    const answers: Record<string, Promise<GitStatus>> = { "/repo": Promise.resolve(REPO), "/other": Promise.resolve(OTHER) };
    stubByDir(answers);
    const { cwd, get } = mountGit("/repo");
    await flushPromises();
    cwd.value = "/other";
    await flushPromises();
    answers["/repo"] = again.promise;
    cwd.value = "/repo";
    await nextTick();
    expect(get()).toEqual(REPO);
    const changed: GitStatus = { ...REPO, dirty: 0, ahead: 1 };
    again.resolve(changed);
    await flushPromises();
    expect(get()).toEqual(changed);
  });

  it("does not remember an unreadable answer over a good one", async () => {
    stubByDir({ "/repo": Promise.resolve(REPO) });
    mountGit("/repo");
    await flushPromises();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ unexpected: true }) })),
    );
    const broken = mountGit("/repo");
    await flushPromises();
    expect(broken.get()).toBeNull();
    stubHangingFetch();
    expect(mountGit("/repo").get()).toEqual(REPO);
  });

  it("remembers a view's newest read even when an older one finishes last", async () => {
    const first = deferred<GitStatus>();
    const second = deferred<GitStatus>();
    const pending = [first, second];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => (pending.shift() ?? deferred<GitStatus>()).promise })),
    );
    const { refresh } = mountGitApi("/repo");
    void refresh();
    await flushPromises();
    second.resolve(OTHER);
    first.resolve(REPO);
    await flushPromises();
    stubHangingFetch();
    expect(mountGit("/repo").get()).toEqual(OTHER);
  });

  it("is shared by every view of the directory, so a fresh mount starts from it", async () => {
    stubByDir({ "/repo": Promise.resolve(REPO) });
    mountGit("/repo");
    await flushPromises();
    stubHangingFetch();
    expect(mountGit("/repo").get()).toEqual(REPO);
  });
});

// #2164. The server answer costs four git processes over the whole worktree, so on a busy
// machine a read outlives POLL_MS. A tick that fires anyway stacks reads that then slow each
// other down — the pileup that saturated a 20-core machine.
describe("useGitStatus — the poll does not stack", () => {
  afterEach(() => vi.useRealTimers());

  it("skips ticks while a read is still in flight", async () => {
    vi.useFakeTimers();
    const fetchMock = stubHangingFetch();
    mountGitApi("/repo"); // the mount read starts and never finishes
    await vi.advanceTimersByTimeAsync(10_000 * 5);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("still reads when the cell moves to a different dir", async () => {
    const fetchMock = stubHangingFetch();
    const { cwd } = mountGitApi("/repo");

    cwd.value = "/other"; // a different question, not a repeat of the one in flight
    await nextTick();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("still reads when a caller asks explicitly", async () => {
    const fetchMock = stubHangingFetch();
    const { refresh } = mountGitApi("/repo");

    void refresh(); // the forced update after a turn finishes

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("resumes polling once the read finishes", async () => {
    vi.useFakeTimers();
    const gate = deferred<boolean>();
    const fetchMock = vi.fn(async () => {
      await gate.promise;
      return { ok: true, json: async () => REPO };
    });
    vi.stubGlobal("fetch", fetchMock);
    mountGitApi("/repo");

    await vi.advanceTimersByTimeAsync(10_000 * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1); // held open: every tick skipped

    gate.resolve(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(2); // free again: the next tick reads
  });
});

// #2164 review (Codex P2). The server coalesces same-dir reads, so the forced post-turn
// refresh has to SAY it is forced — otherwise it joins a read that sampled before the turn
// wrote, and TerminalCell's "a finished turn's changes show immediately" stops being true.
describe("useGitStatus — the forced refresh asks for a fresh read", () => {
  it("marks the explicit refresh with fresh=1", async () => {
    const fetchMock = stubHangingFetch();
    const { refresh } = mountGitApi("/repo");
    void refresh();
    expect(urlOf(fetchMock, 1)).toContain("fresh=1");
  });

  it("does NOT mark the mount read or a poll tick", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => REPO }));
    vi.stubGlobal("fetch", fetchMock);
    mountGitApi("/repo");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(urlOf(fetchMock, 0)).not.toContain("fresh");
    expect(urlOf(fetchMock, 1)).not.toContain("fresh");
    vi.useRealTimers();
  });

  it("does NOT mark a cwd change — a different dir has nothing to join", async () => {
    const fetchMock = stubHangingFetch();
    const { cwd } = mountGitApi("/repo");
    cwd.value = "/other";
    await nextTick();
    expect(urlOf(fetchMock, 1)).toContain("%2Fother");
    expect(urlOf(fetchMock, 1)).not.toContain("fresh");
  });
});

// A thumbnail's header draws no git chip, so its cell sends no read while it is one: each read is
// a git process on the server, and a roster of cells parked off-screen was polling for nothing
// (#3801). Coming back reads once, forced if a turn asked for a read while it was hidden.
describe("useGitStatus — nothing is read while the status is hidden", () => {
  function mountHidden(initiallyHidden: boolean) {
    const cwd = ref<string | null>("/repo");
    const hidden = ref(initiallyHidden);
    let api!: ReturnType<typeof useGitStatus>;
    mount(
      defineComponent({
        setup() {
          api = useGitStatus(cwd, hidden);
          return () => h("div");
        },
      }),
    );
    return { hidden, refresh: () => api.refresh() };
  }
  function stubAnsweringFetch() {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => REPO }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  afterEach(() => vi.useRealTimers());

  it("sends no read on mount or on a tick while hidden, and one on coming back", async () => {
    vi.useFakeTimers();
    const fetchMock = stubAnsweringFetch();
    const { hidden } = mountHidden(true);
    await vi.advanceTimersByTimeAsync(10_000 * 3);
    expect(fetchMock).not.toHaveBeenCalled();
    hidden.value = false;
    await nextTick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf(fetchMock, 0)).not.toContain("fresh");
  });

  it("stops ticking once hidden, after reading while shown", async () => {
    vi.useFakeTimers();
    const fetchMock = stubAnsweringFetch();
    const { hidden } = mountHidden(false);
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    hidden.value = true;
    await nextTick();
    await vi.advanceTimersByTimeAsync(10_000 * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("holds a forced refresh asked for while hidden, and forces the read on coming back", async () => {
    const fetchMock = stubAnsweringFetch();
    const { hidden, refresh } = mountHidden(true);
    await refresh();
    await refresh();
    expect(fetchMock).not.toHaveBeenCalled();
    hidden.value = false;
    await nextTick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf(fetchMock, 0)).toContain("fresh=1");

    hidden.value = true;
    await nextTick();
    hidden.value = false;
    await nextTick();
    expect(urlOf(fetchMock, 1)).not.toContain("fresh");
  });

  it("reads at once on a forced refresh while shown", async () => {
    const fetchMock = stubAnsweringFetch();
    const { refresh } = mountHidden(false);
    await flushPromises();
    await refresh();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(urlOf(fetchMock, 1)).toContain("fresh=1");
  });
});
