// #4260. The Settings modal explains a save that failed, whichever section the control is in.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { noteConfigAdopted } from "../../../../src/composables/configAdopted";
import AppSettingsModal from "../../../../src/components/AppSettingsModal.vue";
import { settingsControlsEn as en } from "../../../../src/i18n/settingsControls/en";
import { settingsControlsJa as ja } from "../../../../src/i18n/settingsControls/ja";
import { settingsControlsKo as ko } from "../../../../src/i18n/settingsControls/ko";
import { settingsControlsZhCN as zhCN } from "../../../../src/i18n/settingsControls/zh-CN";
import { settingsControlsZhTW as zhTW } from "../../../../src/i18n/settingsControls/zh-TW";
import { i18n } from "../../../../src/i18n";
import { configSaveFailure, forgetConfigSaveFailure, noteConfigSaveFailed, type ConfigSaveReason } from "../../../../src/composables/configSaveFailure";

noteConfigAdopted();

const server = { refusal: null as Record<string, unknown> | null };
beforeEach(() => {
  forgetConfigSaveFailure();
  server.refusal = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST" && server.refusal) return new Response(JSON.stringify(server.refusal), { status: 409 });
      return new Response(init?.method === "POST" ? String(init.body) : "{}", { status: 200 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  i18n.global.locale.value = "en";
});

const REQUEST = { askedAt: 1, draft: null };
const NOTICE = '[data-testid="settings-save-failed"]';
const openTab = async (tab: string) => {
  const w = mount(AppSettingsModal, { attachTo: document.body });
  await w.get(`[data-testid="settings-tab-${tab}"]`).trigger("click");
  await flushPromises();
  return w;
};

// Through each kind of saver: a flag, one passed up through the modal, a whole list, bot jobs.
describe.each(["terminalKeys", "push", "sounds", "botJobs"])("a control in the %s pane", (tab) => {
  it("is explained when refused, until a save is taken", async () => {
    server.refusal = { error: "english", code: "unreadable", backup: "config.json.bak-1" };
    const w = await openTab(tab);
    expect(w.find(NOTICE).exists()).toBe(false);
    const box = w.get<HTMLInputElement>(`[data-testid="settings-pane-${tab}"] input[type=checkbox]:not(:disabled)`);
    await box.setValue(!box.element.checked);
    await flushPromises();
    expect(w.get(NOTICE).attributes("role")).toBe("alert");
    expect(w.get(NOTICE).text()).toContain("config.json.bak-1");
    expect(w.get(NOTICE).text()).not.toContain("english");
    expect(w.findAll('[role="alert"]').filter((alert) => alert.text().includes("config.json"))).toHaveLength(1);

    server.refusal = null;
    await box.setValue(!box.element.checked);
    await flushPromises();
    expect(w.find(NOTICE).exists()).toBe(false);
  });
});

it("is gone once Settings was closed, but one that arrives after closing is shown on the next opening", async () => {
  const first = await openTab("push");
  noteConfigSaveFailed(REQUEST, { kind: "unreachable" });
  await flushPromises();
  expect(first.find(NOTICE).exists()).toBe(true);
  first.unmount();
  const second = await openTab("push");
  expect(second.find(NOTICE).exists()).toBe(false);
  second.unmount();
  noteConfigSaveFailed(REQUEST, { kind: "noAnswer" });
  expect((await openTab("push")).find(NOTICE).exists()).toBe(true);
});

it("puts up a new alert when the same reason comes twice, so that it is announced again", async () => {
  const w = await openTab("push");
  noteConfigSaveFailed(REQUEST, { kind: "unreachable" });
  await flushPromises();
  const first = w.get(NOTICE).element;
  noteConfigSaveFailed(REQUEST, { kind: "unreachable" });
  await flushPromises();
  expect(w.get(NOTICE).element).not.toBe(first);
});

// Through the real sections: the draft has to survive every event between the list and its save.
it.each([
  ["prRepos", ["octocat/Hello-World"]],
  ["github", ["gitlab.example.com"]],
  ["launchers", ["Dev", "yarn dev"]],
  ["quickCommands", ["Go", "go on"]],
  ["mcp", ["tools", "http://localhost:9000/mcp"]],
] as const)("marks a save of the %s list with its draft", async (tab, entries) => {
  const w = await openTab(tab);
  const fields = w
    .get(`[data-testid="settings-pane-${tab}"]`)
    .findAll("input")
    .filter((field) => field.attributes("type") !== "checkbox")
    .slice(-entries.length);
  server.refusal = { error: "x", code: "unreadable", backup: null };
  await Promise.all(fields.map((field, index) => field.setValue(entries[index])));
  await fields.at(-1)?.trigger("keydown", { key: "Enter" });
  await flushPromises();
  expect(configSaveFailure.value?.request).toMatchObject({ draft: { takenUpTo: 0 } });
});

const REASONS: [ConfigSaveReason, string, string[]][] = [
  [{ kind: "unreadable", backup: null }, "unreadable", []],
  [{ kind: "unreadable", backup: "copy-name" }, "unreadableBackup", ["copy-name"]],
  [{ kind: "busy", backup: null }, "busy", []],
  [{ kind: "notWritten", backup: null }, "notWritten", []],
  [{ kind: "unreachable" }, "unreachable", []],
  [{ kind: "noAnswer" }, "noAnswer", []],
  [{ kind: "rejected", detail: "odd {answer} @x | y" }, "rejected", ["odd {answer} @x | y"]],
  [{ kind: "unclear", status: 502 }, "unclear", ["502"]],
];
const BUNDLES = { en, ja, ko, "zh-CN": zhCN, "zh-TW": zhTW };

it.each(["en", "ja", "ko", "zh-CN", "zh-TW"] as const)("says each reason in its own words in %s", async (locale) => {
  i18n.global.locale.value = locale;
  const w = await openTab("push");
  const texts = new Map(Object.entries(BUNDLES[locale].configSave));
  expect([...texts.keys()].sort()).toEqual(REASONS.map(([, key]) => key).sort());
  for (const [reason, key, said] of REASONS) {
    noteConfigSaveFailed(REQUEST, reason);
    await flushPromises();
    const expected = said.reduce((text, value) => text.replace(/\{\w+\}/, () => value), texts.get(key) ?? "");
    expect(w.get(NOTICE).text(), key).toBe(expected);
  }
  expect(new Set(texts.values()).size).toBe(REASONS.length);
});
