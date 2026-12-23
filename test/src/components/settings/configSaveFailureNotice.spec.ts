// #4260. The Settings modal explains a save that failed, whichever section the control is in.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import AppSettingsModal from "../../../../src/components/AppSettingsModal.vue";
import { i18n } from "../../../../src/i18n";
import { forgetConfigSaveFailure, noteConfigSaveFailed, type ConfigSaveReason } from "../../../../src/composables/configSaveFailure";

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
    expect(w.findAll('[role="alert"]')).toHaveLength(1);

    server.refusal = null;
    await box.setValue(!box.element.checked);
    await flushPromises();
    expect(w.find(NOTICE).exists()).toBe(false);
  });
});

it("is gone once Settings was closed, but one that arrives after closing is shown on the next opening", async () => {
  const first = await openTab("push");
  noteConfigSaveFailed({ kind: "unreachable" });
  await flushPromises();
  expect(first.find(NOTICE).exists()).toBe(true);
  first.unmount();
  const second = await openTab("push");
  expect(second.find(NOTICE).exists()).toBe(false);
  second.unmount();
  noteConfigSaveFailed({ kind: "noAnswer" });
  expect((await openTab("push")).find(NOTICE).exists()).toBe(true);
});

const REASONS: ConfigSaveReason[] = [
  { kind: "unreadable", backup: null },
  { kind: "unreadable", backup: "copy-name" },
  { kind: "busy", backup: null },
  { kind: "notWritten", backup: null },
  { kind: "unreachable" },
  { kind: "noAnswer" },
  { kind: "other", detail: "odd {answer} @x | y" },
];

it.each(["en", "ja", "ko", "zh-CN", "zh-TW"] as const)("says each reason differently in %s", async (locale) => {
  i18n.global.locale.value = locale;
  const w = await openTab("push");
  const texts: string[] = [];
  for (const reason of REASONS) {
    noteConfigSaveFailed(reason);
    await flushPromises();
    texts.push(w.get(NOTICE).text());
  }
  expect(new Set(texts).size).toBe(REASONS.length);
  expect(texts.join()).not.toContain("settingsControls");
  expect(texts[1]).toContain("copy-name");
  expect(texts.at(-1)).toContain("odd {answer} @x | y");
});
