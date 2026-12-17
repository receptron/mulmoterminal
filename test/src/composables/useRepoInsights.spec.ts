// The dashboard's data lifecycle: what it asks the server, and that nothing it started outlives it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { defineComponent, h, ref, type Ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import type { InsightsResponse } from "../../../common/repoInsights";

type Reply = InsightsResponse | null;
const calls: string[] = [];
const urls: string[] = [];
const replies: Reply[] = [];
let gate: Promise<void> | null = null;
let postGate: Promise<void> | null = null;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

vi.mock("../../../src/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: async (...args: [string, RequestInit?]) => {
    const method = args[1]?.method ?? "GET";
    calls.push(method);
    urls.push(`${method} ${args[0]}`);
    if (method === "POST") {
      if (postGate) await postGate;
      return json({}, 202);
    }
    if (gate) await gate;
    const reply = replies.shift() ?? null;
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
  replies.length = 0;
  gate = null;
  postGate = null;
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
});
