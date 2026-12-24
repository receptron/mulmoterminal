// #4278. A Settings list is saved whole, so an edit made before the config was read replaced the file's
// list. In order: whether the config was read is kept for the page's life, and only the last test reads it.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import AppSettingsModal from "../../../../src/components/AppSettingsModal.vue";
import { SAVES_TO_CONFIG, SETTINGS_TABS, type SettingsTabId } from "../../../../src/components/settings/settingsTabs";
import { provideConfigRefresh } from "../../../../src/composables/configRefresh";
import { useAppConfig } from "../../../../src/composables/useAppConfig";
import { en } from "../../../../src/i18n/en";

const FILE = { prRepos: ["o/x"], repoDirs: { "o/x": "/x" } };
const UNREAD = '[data-testid="settings-config-unread"]';
const pane = (tab: SettingsTabId) => `[data-testid="settings-pane-${tab}"]`;

let answer: () => Response;
let sent: unknown[] = [];

beforeEach(() => {
  sent = [];
  answer = () => new Response("", { status: 502 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: RequestInit) => {
      if (url === "/api/transcribe/model") return new Response(JSON.stringify({ capable: true, model: { name: "base", state: "ready" } }));
      if (url !== "/api/config") return new Response("{}");
      if (init?.method !== "POST") return answer();
      sent.push(JSON.parse(String(init.body)));
      return new Response(String(init.body));
    }),
  );
});

const mountSettings = async () => {
  const { loadConfig } = useAppConfig();
  const Shell = defineComponent({
    setup() {
      provideConfigRefresh(loadConfig);
      return () => h(AppSettingsModal);
    },
  });
  const w = mount(Shell);
  await flushPromises();
  const open = async (tab: SettingsTabId) => {
    await w.get(`[data-testid="settings-tab-${tab}"]`).trigger("click");
    await flushPromises();
  };
  const readAgain = async () => {
    await w.get('[data-testid="settings-config-read-again"]').trigger("click");
    await flushPromises();
  };
  return { w, open, readAgain };
};

describe("Settings before the config has been read", () => {
  it("opens only the sections that do not save to it", async () => {
    const { w, open } = await mountSettings();
    for (const tab of SETTINGS_TABS) {
      await open(tab);
      expect([tab, w.find(UNREAD).exists(), w.find(pane(tab)).exists()]).toEqual([tab, SAVES_TO_CONFIG[tab], !SAVES_TO_CONFIG[tab]]);
    }
    w.unmount();
  });

  it("does not remember a clone, which would be sent as the only one", async () => {
    expect(await useAppConfig().saveRepoDir("o/a", "/a")).toBe(false);
    expect(sent).toEqual([]);
  });

  it("opens the section once Read again gets the config, and the next edit keeps what the file has", async () => {
    const { w, open, readAgain } = await mountSettings();
    await open("prRepos");
    await readAgain();
    expect(w.find(UNREAD).exists()).toBe(true);
    answer = () => new Response("[]");
    await readAgain();
    expect(w.find(UNREAD).exists()).toBe(true);

    answer = () => new Response(JSON.stringify(FILE));
    await readAgain();
    expect(w.find(UNREAD).exists()).toBe(false);
    const section = w.get(pane("prRepos"));
    await section.get("input[type=text]").setValue("o/a");
    await section
      .findAll("button")
      .filter((b) => b.text() === en.settings.common.add)[0]
      .trigger("click");
    await flushPromises();
    await useAppConfig().saveRepoDir("o/a", "/a");
    expect(sent).toEqual([{ prRepos: ["o/x", "o/a"] }, { repoDirs: { "o/x": "/x", "o/a": "/a" } }]);
    w.unmount();
  });
});
