// The page's wait for Check and Install outlasts the default slow-command timeout, because the
// server finishes an install the page has stopped waiting for: giving up early reports a failure
// for an install that then happens.
import { describe, it, expect, vi, afterEach } from "vitest";
import { INSTALL_REQUEST_TIMEOUT_MS, checkPlugin, installPlugin, listInstalledPlugins } from "../../../../src/components/settings/installedPluginsApi";
import { SLOW_COMMAND_TIMEOUT_MS } from "../../../../src/utils/fetchWithTimeout";

const PLAN = { name: "p", version: "1.0.0", source: "npm:p@1.0.0", tgz: "p.tgz", replaces: null };

// A fetch that answers only when its signal aborts, as a slow server would look to the page.
const neverAnswers = () =>
  vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason ?? new Error("aborted")));
      }),
  );

afterEach(() => {
  vi.useRealTimers();
});

describe("installed-plugin requests", () => {
  for (const [name, start] of [
    ["Check", () => checkPlugin("p")],
    ["Install", () => installPlugin("p", PLAN)],
  ] as const) {
    it(`keeps waiting for ${name} past the default timeout, and gives up at its own`, async () => {
      vi.useFakeTimers();
      globalThis.fetch = neverAnswers() as unknown as typeof fetch;
      let settled = false;
      const pending = start().then((answer) => ((settled = true), answer));
      await vi.advanceTimersByTimeAsync(SLOW_COMMAND_TIMEOUT_MS + 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(INSTALL_REQUEST_TIMEOUT_MS);
      expect((await pending).ok).toBe(false);
    });
  }

  it("does not stretch the plain list read", async () => {
    vi.useFakeTimers();
    globalThis.fetch = neverAnswers() as unknown as typeof fetch;
    let settled = false;
    const pending = listInstalledPlugins().then((answer) => ((settled = true), answer));
    await vi.advanceTimersByTimeAsync(SLOW_COMMAND_TIMEOUT_MS + 1);
    expect(settled).toBe(true);
    expect((await pending).ok).toBe(false);
  });
});
