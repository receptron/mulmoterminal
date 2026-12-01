// What the page does when the server lists a plugin whose View it cannot import. The import itself
// cannot be substituted here, so these cases are the ones decided before it: a plugin that ships no
// View, and a probe that fails for another reason.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { defineComponent } from "vue";

const answers = new Map<string, () => Response>();
const asked: string[] = [];
const connects: (() => void)[] = [];
const channels = new Map<string, () => void>();
vi.mock("../../src/utils/fetchWithTimeout", () => ({
  fetchWithTimeout: (url: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${url}`);
    const answer = answers.get(`${init?.method ?? "GET"} ${url}`);
    return Promise.resolve(answer ? answer() : new Response("", { status: 404 }));
  },
}));
vi.mock("../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, callback: () => void) => {
      channels.set(channel, callback);
      return () => channels.delete(channel);
    },
    onConnect: (callback: () => void) => {
      connects.push(callback);
      return () => undefined;
    },
  }),
}));

const { loadInstalledPluginViews, followInstalledPluginViews } = await import("../../src/runtimePluginLoader");
const { INSTALLED_PLUGINS_CHANGED_CHANNEL } = await import("../../common/installedPlugins");
const { getPlugin, replaceInstalledPlugin } = await import("../../src/plugins-registry");

const Old = defineComponent({ name: "OldView", render: () => null });
const KEY = "c".repeat(64);
const BASE = "/api/plugins/runtime/server-only/2.0.0";
const listing = { plugins: [{ name: "server-only", version: "2.0.0", toolName: "sharedTool", assetBase: BASE, contentKey: KEY }] };

beforeEach(() => {
  answers.clear();
  asked.length = 0;
  answers.set("GET /api/plugins/runtime/list", () => Response.json(listing));
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("following the installed plugins", () => {
  it("drops the View a tool had when the package now taking it ships none", async () => {
    replaceInstalledPlugin({ toolName: "sharedTool", viewComponent: Old });
    await loadInstalledPluginViews();
    expect(getPlugin("sharedTool")).toBeUndefined();
  });

  it("keeps the View it has when the probe fails for another reason", async () => {
    replaceInstalledPlugin({ toolName: "keptTool", viewComponent: Old });
    answers.set("GET /api/plugins/runtime/list", () =>
      Response.json({ plugins: [{ ...listing.plugins[0], toolName: "keptTool", contentKey: "d".repeat(64) }] }),
    );
    answers.set(`HEAD ${BASE}/@${"d".repeat(64)}/dist/vue.js`, () => new Response("", { status: 500 }));
    await loadInstalledPluginViews();
    expect(getPlugin("keptTool")?.viewComponent).toBe(Old);
  });

  it("lists again on every connect, the first included, and on each change", async () => {
    followInstalledPluginViews();
    const lists = () => asked.filter((request) => request === "GET /api/plugins/runtime/list").length;
    await vi.waitFor(() => expect(lists()).toBe(1));
    expect(connects).toHaveLength(1);
    connects[0]?.();
    await vi.waitFor(() => expect(lists()).toBe(2));
    channels.get(INSTALLED_PLUGINS_CHANGED_CHANNEL)?.();
    await vi.waitFor(() => expect(lists()).toBe(3));
  });
});
