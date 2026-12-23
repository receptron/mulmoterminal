// Reading the dialog a session is blocked on. `lookUpOpenQuestion` tells a failed read from "nothing
// is asked", which the board's reply gate depends on (#3185); `fetchOpenQuestion`, which the grid
// uses, answers null for both, as it always has.
import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchOpenQuestion, lookUpOpenQuestion, postAnswer, postWords } from "../../../src/composables/openQuestion";

const question = { sessionId: "s", toolUseId: "t", questions: [{ question: "q", header: "h", options: [{ label: "a" }], multiSelect: false }] };

const answer = (make: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(make));

afterEach(() => vi.unstubAllGlobals());

describe("lookUpOpenQuestion", () => {
  it("reports the open dialog, or a successful read that found none", async () => {
    answer(async () => new Response(JSON.stringify({ question })));
    expect(await lookUpOpenQuestion("s")).toEqual({ ok: true, question });
    answer(async () => new Response(JSON.stringify({ question: null })));
    expect(await lookUpOpenQuestion("s")).toEqual({ ok: true, question: null });
    answer(async () => new Response(JSON.stringify({ question: { toolUseId: 1 } })));
    expect(await lookUpOpenQuestion("s")).toEqual({ ok: true, question: null });
  });

  it.each<[string, () => Promise<Response>]>([
    ["an error status", async () => new Response("{}", { status: 500 })],
    ["a body that is not JSON", async () => new Response("oops")],
    ["a body that is not an object", async () => new Response("[]")],
    ["a network failure", async () => Promise.reject(new Error("net"))],
  ])("is a failed lookup for %s, not an absence", async (_case, make) => {
    answer(make);
    expect(await lookUpOpenQuestion("s")).toEqual({ ok: false });
    answer(make);
    expect(await fetchOpenQuestion("s")).toBeNull();
  });
});

describe("an answer that nothing came back for", () => {
  it.each([
    ["picks", () => postAnswer("s", "q", [[0]])],
    ["words", () => postWords("s", "q", "mine")],
  ])("may have been typed, so it is to be finished in the terminal: %s", async (_what, send) => {
    answer(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await send()).toBe("partial");
  });

  it.each<[string, () => Promise<Response>, string]>([
    ["the way to a remote host gave up", async () => Response.json({ error: "lx did not answer" }, { status: 502 }), "partial"],
    ["the answer was cut short", async () => new Response('{"ok":fal', { status: 409 }), "partial"],
    ["the host refused it", async () => Response.json({ ok: false, reason: "closed" }, { status: 409 }), "closed"],
    ["the request was not taken", async () => Response.json({ error: "invalid sessionId" }, { status: 400 }), "unwritable"],
  ])("tells what may have been typed from what was not: %s", async (_what, make, failure) => {
    answer(make);
    expect(await postAnswer("s", "q", [[0]])).toBe(failure);
  });

  it("is waited for longer than a question is, since it is typed key by key", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_path: string, { signal }: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
      ),
    );
    const settled = vi.fn();
    void postAnswer("s", "q", [[0, 1, 2, 3]]).then(settled);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(settled).toHaveBeenCalledExactlyOnceWith("partial");
    vi.useRealTimers();
  });
});
