// The dashboard's data lifecycle: what it asks the server, and that nothing it started outlives it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { defineComponent, h, ref, type Ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { emptyInsightsStore, type InsightsResponse } from "../../../common/repoInsights";
import { buildInsightsReport } from "../../../common/repoInsightsReport";

type Reply = InsightsResponse | null;
const calls: string[] = [];
const urls: string[] = [];
const postBodies: unknown[] = [];
const replies: Reply[] = [];
let gate: Promise<void> | null = null;
let postGate: Promise<void> | null = null;
// When set, each GET waits here until the test answers it, in whatever order the test chooses.
let heldGets: ((reply: Reply) => void)[] | null = null;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

vi.mock("../../../src/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: async (...args: [string, RequestInit?]) => {
    const method = args[1]?.method ?? "GET";
    calls.push(method);
    urls.push(`${method} ${args[0]}`);
    if (method === "POST") {
      postBodies.push(JSON.parse(String(args[1]?.body ?? "null")));
      if (postGate) await postGate;
      return json({}, 202);
    }
    if (gate) await gate;
    const held = heldGets;
    const reply = held ? await new Promise<Reply>((resolve) => held.push(resolve)) : (replies.shift() ?? null);
    return reply === null ? json({ error: "down" }, 500) : json(reply);
  },
}));

const { useRepoInsights } = await import("../../../src/composables/useRepoInsights");

const response = (state: "idle" | "syncing"): InsightsResponse => ({ repo: "o/r", report: null, sync: { state, error: null } });

function mountWith(repo: Ref<string | null>) {
  const holder: { state?: ReturnType<typeof useRepoInsights> } = {};
  const Host = defineComponent({
    setup() {
      holder.state = useRepoInsights(repo);
      return () => h("div");
    },
  });
  const wrapper = mount(Host);
  if (!holder.state) throw new Error("not mounted");
  return { wrapper, state: holder.state };
}

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  urls.length = 0;
  postBodies.length = 0;
  replies.length = 0;
  gate = null;
  postGate = null;
  heldGets = null;
});
afterEach(() => vi.useRealTimers());

describe("useRepoInsights", () => {
  it("reads what is stored, then starts a sync and polls until it ends", async () => {
    replies.push(response("idle"), response("syncing"), response("idle"));
    const { state } = mountWith(ref("o/r"));
    await flushPromises();
    expect(calls).toEqual(["GET", "POST", "GET"]);
    expect(state.sync.value.state).toBe("syncing");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls).toEqual(["GET", "POST", "GET", "GET"]);
    expect(state.sync.value.state).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);
  });

  // A failed read leaves nothing that will ever end the sync state, so Refresh must come back.
  it("gives Refresh back when a poll fails", async () => {
    replies.push(response("idle"), response("syncing"), null);
    const { state } = mountWith(ref("o/r"));
    await flushPromises();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(state.failed.value).toBe(true);
    expect(state.sync.value.state).toBe("idle");
  });

  it("starts nothing after it is unmounted mid-request", async () => {
    let release: () => void = () => undefined;
    gate = new Promise((resolve) => (release = resolve));
    replies.push(response("syncing"));
    const { wrapper } = mountWith(ref("o/r"));
    wrapper.unmount();
    release();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toEqual(["GET"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops the old repo's work when the repo changes", async () => {
    let release: () => void = () => undefined;
    gate = new Promise((resolve) => (release = resolve));
    replies.push(response("syncing"), response("idle"), response("idle"), response("idle"));
    const repo = ref<string | null>("o/r");
    const { state } = mountWith(repo);
    repo.value = "o/other";
    await flushPromises();
    gate = null;
    release();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(10_000);
    // One sync started, for the repo now shown; the first repo's read ended without one.
    expect(calls.filter((method) => method === "POST")).toHaveLength(1);
    expect(postBodies).toEqual([{ repo: "o/other" }]);
    expect(state.sync.value.state).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not read the old repo again when the repo changes while its sync is being started", async () => {
    let release: () => void = () => undefined;
    postGate = new Promise((resolve) => (release = resolve));
    replies.push(response("idle"), response("idle"), response("idle"));
    const repo = ref<string | null>("o/r");
    mountWith(repo);
    await flushPromises();
    repo.value = "o/other";
    postGate = null;
    release();
    await flushPromises();
    expect(urls.filter((url) => url.startsWith("GET") && url.includes("o%2Fr"))).toHaveLength(1);
  });

  // Two quick refreshes of the same repo: the earlier one's answer arriving last must not put an
  // old report and a "syncing" back over the newer result, nor start polling again.
  it("ignores an earlier refresh that answers after a later one", async () => {
    replies.push(response("idle"), response("idle"));
    const { state } = mountWith(ref<string | null>("o/r"));
    await flushPromises();
    const held: ((reply: Reply) => void)[] = [];
    heldGets = held;
    void state.refresh();
    await flushPromises();
    void state.refresh();
    await flushPromises();
    expect(held).toHaveLength(2);
    held[1]?.(response("idle"));
    await flushPromises();
    held[0]?.(response("syncing"));
    await flushPromises();
    expect(state.sync.value.state).toBe("idle");
    heldGets = null;
    const before = calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(before);
  });

  describe("coming back to a repository", () => {
    const NOW = new Date("2026-12-19T12:00:00Z");
    const syncedReport = (syncedAt: string) => ({ ...buildInsightsReport(emptyInsightsStore("o/r"), NOW), syncedAt });
    const answer = (syncedAt: string): InsightsResponse => ({ repo: "o/r", report: syncedReport(syncedAt), sync: { state: "idle", error: null } });

    it("reads but does not sync a report synced moments ago", async () => {
      vi.setSystemTime(NOW);
      replies.push(answer("2026-12-19T11:59:00Z"));
      mountWith(ref("o/r"));
      await flushPromises();
      expect(calls).toEqual(["GET"]);
    });

    it("still syncs a report synced long ago, and Refresh syncs a fresh one", async () => {
      vi.setSystemTime(NOW);
      replies.push(answer("2026-12-19T10:00:00Z"), answer("2026-12-19T12:00:00Z"));
      const { state } = mountWith(ref("o/r"));
      await flushPromises();
      expect(calls).toEqual(["GET", "POST", "GET"]);
      replies.push(answer("2026-12-19T12:00:00Z"));
      await state.refresh();
      await flushPromises();
      expect(calls).toEqual(["GET", "POST", "GET", "POST", "GET"]);
    });

    it("shows what the page last had for the repo before the server answers again", async () => {
      vi.setSystemTime(NOW);
      replies.push(answer("2026-12-19T11:59:00Z"));
      const first = mountWith(ref("o/r"));
      await flushPromises();
      first.wrapper.unmount();
      let release: () => void = () => undefined;
      gate = new Promise<void>((resolve) => (release = resolve));
      replies.push(answer("2026-12-19T11:59:00Z"));
      const { state } = mountWith(ref("o/r"));
      expect(state.loaded.value).toBe(true);
      expect(state.report.value?.syncedAt).toBe("2026-12-19T11:59:00Z");
      release();
      await flushPromises();
    });

    it("is the same report however the repository is spelled", async () => {
      vi.setSystemTime(NOW);
      replies.push(answer("2026-12-19T11:59:00Z"));
      const first = mountWith(ref("Org/App"));
      await flushPromises();
      first.wrapper.unmount();
      gate = new Promise<void>(() => undefined);
      const { state } = mountWith(ref("org/app"));
      expect(state.loaded.value).toBe(true);
      expect(state.report.value?.syncedAt).toBe("2026-12-19T11:59:00Z");
    });

    it("remembers that the server had no report, too", async () => {
      replies.push(response("idle"), response("idle"), response("idle"));
      const first = mountWith(ref("o/r"));
      await flushPromises();
      first.wrapper.unmount();
      gate = new Promise<void>(() => undefined);
      const { state } = mountWith(ref("o/r"));
      expect(state.loaded.value).toBe(true);
      expect(state.report.value).toBeNull();
    });

    it("still tries a sync when the first read fails", async () => {
      replies.push(null, response("idle"));
      mountWith(ref("o/r"));
      await flushPromises();
      expect(calls).toEqual(["GET", "POST", "GET"]);
    });

    it("starts no second sync while one is running, and polls it", async () => {
      vi.setSystemTime(NOW);
      replies.push({ ...answer("2026-12-19T09:00:00Z"), sync: { state: "syncing", error: null } }, answer("2026-12-19T12:00:00Z"));
      mountWith(ref("o/r"));
      await flushPromises();
      expect(calls).toEqual(["GET"]);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(calls).toEqual(["GET", "GET"]);
    });

    it("lets Refresh overtake an open whose read is still out, and remembers Refresh's report", async () => {
      vi.setSystemTime(NOW);
      heldGets = [];
      const held = heldGets;
      const first = mountWith(ref("o/r"));
      await flushPromises();
      const refreshed = first.state.refresh();
      await flushPromises();
      held[1]?.(answer("2026-12-19T12:00:00Z"));
      await refreshed;
      held[0]?.(answer("2026-12-19T08:00:00Z"));
      await flushPromises();
      expect(first.state.report.value?.syncedAt).toBe("2026-12-19T12:00:00Z");
      first.wrapper.unmount();
      heldGets = null;
      gate = new Promise<void>(() => undefined);
      const { state } = mountWith(ref("o/r"));
      expect(state.report.value?.syncedAt).toBe("2026-12-19T12:00:00Z");
    });

    it("replaces a remembered fresh report with an older one from the server, and syncs it", async () => {
      vi.setSystemTime(NOW);
      replies.push(answer("2026-12-19T11:59:00Z"));
      const first = mountWith(ref("o/r"));
      await flushPromises();
      first.wrapper.unmount();
      calls.length = 0;
      replies.push(answer("2026-12-19T08:00:00Z"), answer("2026-12-19T12:00:00Z"));
      let releasePost: () => void = () => undefined;
      postGate = new Promise<void>((resolve) => (releasePost = resolve));
      const second = mountWith(ref("o/r"));
      expect(second.state.report.value?.syncedAt).toBe("2026-12-19T11:59:00Z");
      await flushPromises();
      expect(second.state.report.value?.syncedAt).toBe("2026-12-19T08:00:00Z");
      releasePost();
      await flushPromises();
      expect(calls).toEqual(["GET", "POST", "GET"]);
      expect(second.state.report.value?.syncedAt).toBe("2026-12-19T12:00:00Z");
      second.wrapper.unmount();
      gate = new Promise<void>(() => undefined);
      const third = mountWith(ref("o/r"));
      expect(third.state.report.value?.syncedAt).toBe("2026-12-19T12:00:00Z");
    });

    it("keeps each repository's report to itself", async () => {
      vi.setSystemTime(NOW);
      replies.push(answer("2026-12-19T11:59:00Z"));
      const first = mountWith(ref("o/r"));
      await flushPromises();
      first.wrapper.unmount();
      gate = new Promise<void>(() => undefined);
      const { state } = mountWith(ref("o/other"));
      expect(state.loaded.value).toBe(false);
      expect(state.report.value).toBeNull();
    });
  });

  it("keeps the report object while the server answers the same report", async () => {
    const report = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-02-15T00:00:00Z"));
    const same = (state: "idle" | "syncing"): InsightsResponse => ({ repo: "o/r", report: structuredClone(report), sync: { state, error: null } });
    replies.push(same("idle"), same("syncing"), same("idle"));
    const { state } = mountWith(ref<string | null>("o/r"));
    await flushPromises();
    const shown = state.report.value;
    await vi.advanceTimersByTimeAsync(10_000);
    await flushPromises();
    expect(shown).not.toBeNull();
    expect(state.report.value).toBe(shown);
  });
});
