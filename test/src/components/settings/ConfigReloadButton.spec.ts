// #2627. The Settings button that reads config.json again.
import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import { configSaveTicket, forgetConfigSaveFailure, noteConfigSaveFailed } from "../../../../src/composables/configSaveFailure";
import { createWholeListSaver } from "../../../../src/composables/wholeListSaver";
import { i18n } from "../../../../src/i18n";

const outcome = vi.hoisted(() => ({ value: { ok: true } as { ok: true } | { ok: false; error: string; problems: string[] } }));
const order = vi.hoisted(() => ({ calls: [] as string[], answers: [] as (() => void)[], duringReload: () => {} }));
vi.mock("../../../../src/composables/configReload", () => ({
  reloadConfigFile: async () => {
    order.calls.push("reload");
    order.duringReload();
    return outcome.value;
  },
}));
vi.mock("../../../../src/composables/postConfigField", () => ({
  postConfigField: (_field: string, value: unknown) => {
    order.calls.push(`save ${String(value)}`);
    return new Promise((resolve) => order.answers.push(() => resolve({ ok: true, value })));
  },
}));

const ConfigReloadButton = (await import("../../../../src/components/settings/ConfigReloadButton.vue")).default;

afterEach(() => {
  outcome.value = { ok: true };
  order.calls = [];
  order.answers = [];
  order.duringReload = () => {};
  forgetConfigSaveFailure();
});

describe("ConfigReloadButton", () => {
  it("says it was reloaded when the server adopted the file", async () => {
    const wrapper = mount(ConfigReloadButton, { global: { plugins: [i18n] } });
    await wrapper.find('[data-testid="settings-config-reload"]').trigger("click");
    await flushPromises();
    expect(wrapper.emitted("reloaded")).toHaveLength(1);
    expect(wrapper.find('[data-testid="settings-config-reload-refused"]').exists()).toBe(false);
  });

  it("shows why it refused, with the keymap entries, and does not reload", async () => {
    outcome.value = { ok: false, error: "the keymap would stop MulmoTerminal from starting", problems: ["  keymap.zoom-next: bad"] };
    const wrapper = mount(ConfigReloadButton, { global: { plugins: [i18n] } });
    await wrapper.find('[data-testid="settings-config-reload"]').trigger("click");
    await flushPromises();
    expect(wrapper.emitted("reloaded")).toBeUndefined();
    const refused = wrapper.find('[data-testid="settings-config-reload-refused"]');
    expect(refused.text()).toContain("keymap would stop");
    expect(refused.text()).toContain("keymap.zoom-next");
  });

  // Reloading the page drops a save that is still waiting for its turn.
  it("waits for every edit of a list to be saved, those made during the reload too", async () => {
    const { save } = createWholeListSaver<string[]>("prRepos", ref<string[]>([]), () => []);
    order.duringReload = () => void save(["c"]);
    void save(["a"]);
    void save(["b"]);
    const wrapper = mount(ConfigReloadButton, { global: { plugins: [i18n] } });
    await wrapper.find('[data-testid="settings-config-reload"]').trigger("click");
    await flushPromises();
    expect(order.calls).toEqual(["save a"]);
    for (const calls of [
      ["save a", "save b"],
      ["save a", "save b", "reload", "save c"],
    ]) {
      order.answers.at(-1)?.();
      await flushPromises();
      expect(order.calls).toEqual(calls);
      expect(wrapper.emitted("reloaded")).toBeUndefined();
    }
    order.answers.at(-1)?.();
    await flushPromises();
    expect(wrapper.emitted("reloaded")).toHaveLength(1);
  });

  // The reason a save was refused is on this page only, so reloading it would hide it.
  const refuse = () => noteConfigSaveFailed({ askedAt: configSaveTicket(), draft: null }, { kind: "busy", backup: null });
  const button = () => mount(ConfigReloadButton, { global: { plugins: [i18n] } });
  const click = async (wrapper: ReturnType<typeof button>) => {
    await wrapper.find('[data-testid="settings-config-reload"]').trigger("click");
    await flushPromises();
  };

  it("does not start when a save it waited for is refused, and does on another click", async () => {
    const { save } = createWholeListSaver<string[]>("prRepos", ref<string[]>([]), () => []);
    void save(["a"]);
    const wrapper = button();
    await click(wrapper);
    refuse();
    order.answers[0]();
    await flushPromises();
    expect(order.calls).toEqual(["save a"]);
    expect(wrapper.emitted("reloaded")).toBeUndefined();
    await click(wrapper);
    expect(wrapper.emitted("reloaded")).toHaveLength(1);
  });

  it("keeps the page when a save is refused during the reload", async () => {
    order.duringReload = refuse;
    const wrapper = button();
    await click(wrapper);
    expect(wrapper.emitted("reloaded")).toBeUndefined();
    order.duringReload = () => {};
    await click(wrapper);
    expect(wrapper.emitted("reloaded")).toHaveLength(1);
  });
});
