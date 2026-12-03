import { describe, it, expect, vi, beforeEach } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import { flushPromises } from "@vue/test-utils";

// The apps the cell beside the pane can call (#3838), read per session. A list asked for an earlier
// cell that arrives late must not replace the current cell's.

vi.mock("../../../src/utils/fetchWithTimeout", () => ({ fetchWithTimeout: vi.fn() }));
const { fetchWithTimeout } = await import("../../../src/utils/fetchWithTimeout");
const { useOpenWithApps } = await import("../../../src/composables/useOpenWithApps");

const appsBody = (name: string) => ({
  apps: [
    { toolName: name, group: "render", opensFiles: { extensions: [".jpg"], pathArgument: "imagePath", arguments: {} } },
    { toolName: "presentChart", group: "render" },
  ],
});
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** One held answer per session, released by the test in whatever order it likes. */
function heldAnswers() {
  const release = new Map<string, (res: Response) => void>();
  vi.mocked(fetchWithTimeout).mockImplementation(
    (input: RequestInfo | URL) =>
      new Promise<Response>((resolve) => {
        const url = String(input);
        release.set(new URLSearchParams(url.slice(url.indexOf("?"))).get("sessionId") ?? "", resolve);
      }),
  );
  return (session: string, res: Response) => release.get(session)?.(res);
}

function start(initial: string | null) {
  const session = ref<string | null>(initial);
  const scope = effectScope();
  const apps = scope.run(() => useOpenWithApps(() => session.value));
  if (!apps) throw new Error("the scope ran");
  return { session, apps, stop: () => scope.stop() };
}

const names = (apps: { value: { name: string }[] }) => apps.value.map((app) => app.name);

beforeEach(() => {
  vi.mocked(fetchWithTimeout).mockReset();
});

describe("useOpenWithApps", () => {
  it("keeps only the apps that declare files, for the session asked about", async () => {
    vi.mocked(fetchWithTimeout).mockResolvedValue(answer(appsBody("retouchPhoto")));
    const { apps, stop } = start("s1");
    await flushPromises();
    expect(names(apps)).toEqual(["retouchPhoto"]);
    expect(vi.mocked(fetchWithTimeout).mock.calls[0]?.[0]).toBe("/api/apps?sessionId=s1");
    stop();
  });

  it("lets a late answer for the previous cell lose to the current one", async () => {
    const release = heldAnswers();
    const { session, apps, stop } = start("A");
    session.value = "B";
    await nextTick();
    release("B", answer(appsBody("forB")));
    await flushPromises();
    release("A", answer(appsBody("forA")));
    await flushPromises();
    expect(names(apps)).toEqual(["forB"]);
    stop();
  });

  it("empties the list the moment the cell changes, before the new one arrives", async () => {
    const release = heldAnswers();
    const { session, apps, stop } = start("A");
    release("A", answer(appsBody("forA")));
    await flushPromises();
    session.value = "B";
    await nextTick();
    expect(names(apps)).toEqual([]);
    stop();
  });

  it("asks nothing without a cell, and offers nothing when the list cannot be read", async () => {
    const none = start(null);
    await flushPromises();
    expect(fetchWithTimeout).not.toHaveBeenCalled();
    expect(names(none.apps)).toEqual([]);
    none.stop();

    vi.mocked(fetchWithTimeout).mockResolvedValue(answer({ error: "nope" }, 500));
    const refused = start("s1");
    await flushPromises();
    expect(names(refused.apps)).toEqual([]);
    refused.stop();

    vi.mocked(fetchWithTimeout).mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const offline = start("s1");
    await flushPromises();
    expect(names(offline.apps)).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    offline.stop();
  });
});
