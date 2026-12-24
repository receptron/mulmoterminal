// #4280. After "Reload config file" the page can still be here: the browser asks before leaving a running
// terminal, and the answer can be lost. What it offers has to be what the server now runs on.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { router } from "../../../src/router";
import { useAppConfig } from "../../../src/composables/useAppConfig";
import { settingsOpen } from "../../../src/composables/settingsOpener";
import { copyOnSelect, saveCopyOnSelect } from "../../../src/composables/copyOnSelect";
import GridView from "../../../src/components/GridView.vue";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {}, onConnect: () => () => {} }),
}));
// Staying on the page: the reload was asked for and did not happen.
const page = vi.hoisted(() => ({ reloads: 0 }));
vi.mock("../../../src/utils/reloadPage", () => ({ reloadPage: () => (page.reloads += 1) }));

const A = { label: "A", command: "echo a" };
const B = { label: "B", command: "echo b" };
const server = { launchers: [A, B], copyOnSelect: true, held: null as Promise<void> | null, answer: async (): Promise<Response> => new Response("{}") };

beforeEach(async () => {
  page.reloads = 0;
  server.launchers = [A, B];
  server.copyOnSelect = true;
  server.held = null;
  await router.push("/terminals");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: RequestInit) => {
      if (url === "/api/config/reload") {
        server.launchers = [B];
        return server.answer();
      }
      if (url !== "/api/config") return new Response("{}");
      if (init?.method === "POST") server.copyOnSelect = false;
      const body = JSON.stringify({ cwd: "/w", home: "/w", launchers: server.launchers, copyOnSelect: server.copyOnSelect });
      if (init?.method !== "POST") await server.held;
      return new Response(body);
    }),
  );
});
afterEach(() => {
  settingsOpen.value = false;
  vi.unstubAllGlobals();
});

const reloadConfigFile = async () => {
  const view = mount(GridView, { global: { stubs: { TerminalGrid: true, AppToolbar: true } } });
  await flushPromises();
  expect(useAppConfig().launchers.value).toEqual([A, B]);
  settingsOpen.value = true;
  await flushPromises();
  vi.mocked(fetch).mockClear();
  await view.get('[data-testid="settings-config-reload"]').trigger("click");
  await flushPromises();
  view.unmount();
};
const asked = (): unknown[] => vi.mocked(fetch).mock.calls.map(([url]) => url);

it.each([
  { name: "the user stays", answer: async () => new Response("{}"), reloads: 1 },
  { name: "the answer is lost", answer: () => Promise.reject(new TypeError("Failed to fetch")), reloads: 0 },
])("has the server's list when $name", async ({ answer, reloads }) => {
  server.answer = answer;
  await reloadConfigFile();
  expect(page.reloads).toBe(reloads);
  expect(useAppConfig().launchers.value).toEqual([B]);
});

// The check for missing directories follows a config read, and has the server take the directory list of
// the file it has just refused.
it.each([JSON.stringify({ error: "the keymap would stop it", problems: [] }), "{"])(
  "asks for nothing more when the server refused the file: %s",
  async (body) => {
    server.answer = async () => new Response(body, { status: 409 });
    await reloadConfigFile();
    expect(asked().filter((url) => String(url).startsWith("/api/config"))).toEqual(["/api/config/reload"]);
    expect(page.reloads).toBe(0);
  },
);

it("keeps a setting saved while it reads the config again, and still takes the server's list", async () => {
  server.answer = async () => new Response("{}");
  let release = (): void => {};
  const view = mount(GridView, { global: { stubs: { TerminalGrid: true, AppToolbar: true } } });
  await flushPromises();
  settingsOpen.value = true;
  await flushPromises();
  server.held = new Promise((resolve) => (release = resolve));
  await view.get('[data-testid="settings-config-reload"]').trigger("click");
  await flushPromises();
  expect(await saveCopyOnSelect(false)).toBe(true);
  release();
  await flushPromises();
  expect(copyOnSelect.value).toBe(false);
  expect(useAppConfig().launchers.value).toEqual([B]);
  view.unmount();
});
