import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import { lookUpOpenQuestion, noteAgentRestarted, startedBySession, startupPassed } from "../../../src/composables/openQuestion";
import { useStillStarting } from "../../../src/composables/sessionStarted";

const answers = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));

describe("useStillStarting", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    startedBySession.clear();
    fetchMock = vi.fn(() => answers({ question: null, started: false }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const run = (noTurnYet = ref(true)) => {
    const scope = effectScope();
    const starting = scope.run(() => useStillStarting(() => "s1", noTurnYet));
    if (!starting) throw new Error("no scope");
    return { starting, scope };
  };

  it("asks nothing of its own before the chat's lookup has answered", async () => {
    const { starting, scope } = run();
    await vi.advanceTimersByTimeAsync(6000);
    expect(starting.value).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    scope.stop();
  });

  it("asks again while the host says the agent has not started, and ends when it has", async () => {
    const { starting, scope } = run();
    await lookUpOpenQuestion("s1");
    await nextTick();
    expect(starting.value).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockImplementation(() => answers({ question: null, started: true }));
    await vi.advanceTimersByTimeAsync(1500);
    await nextTick();
    expect(starting.value).toBe(false);
    const asked = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(6000);
    expect(fetchMock).toHaveBeenCalledTimes(asked);
    scope.stop();
  });

  it("stays open, unasked, against a host that does not say", async () => {
    fetchMock.mockImplementation(() => answers({ question: null }));
    const { starting, scope } = run();
    await lookUpOpenQuestion("s1");
    await vi.advanceTimersByTimeAsync(6000);
    expect(starting.value).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    scope.stop();
  });

  it("is over for a session that has had a turn, whatever the host said", async () => {
    const { starting, scope } = run(ref(false));
    await lookUpOpenQuestion("s1");
    await vi.advanceTimersByTimeAsync(6000);
    expect(starting.value).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    scope.stop();
  });

  it("does not take an answer asked for before a restart as being about the replacement", async () => {
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (release = resolve)));
    const lookup = lookUpOpenQuestion("s1");
    noteAgentRestarted("s1");
    release(await answers({ question: null, started: true }));
    await lookup;
    expect(startedBySession.get("s1")).toBe(false);
    expect(await lookup).toEqual({ ok: false });
    fetchMock.mockImplementationOnce(() => answers({ question: null, started: true }));
    await lookUpOpenQuestion("s1");
    expect(startedBySession.get("s1")).toBe(true);
  });
});

describe("startupPassed", () => {
  const lookup = (startup: boolean) => ({ ok: true as const, question: null, ...(startup ? { startup: true } : {}) });

  it("is true once, for the first lookup after the startup screen stopped being reported", () => {
    expect(startupPassed("s2", lookup(true))).toBe(false);
    expect(startupPassed("s2", lookup(true))).toBe(false);
    expect(startupPassed("s2", lookup(false))).toBe(true);
    expect(startupPassed("s2", lookup(false))).toBe(false);
  });

  it("is false for a session never held at one, and for no session", () => {
    expect(startupPassed("s3", lookup(false))).toBe(false);
    expect(startupPassed(null, lookup(true))).toBe(false);
  });

  it("is not released by a lookup asked for before a restart, which is about the process that is gone", async () => {
    expect(startupPassed("s4", lookup(true))).toBe(false);
    let release: (response: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (release = resolve))),
    );
    const pending = lookUpOpenQuestion("s4");
    noteAgentRestarted("s4");
    release(await answers({ question: null, dialogPending: false, started: true }));
    const stale = await pending;
    vi.unstubAllGlobals();
    // ChatView applies only a lookup that answered, and `startupPassed` is asked from there.
    expect(stale.ok).toBe(false);
  });
});
