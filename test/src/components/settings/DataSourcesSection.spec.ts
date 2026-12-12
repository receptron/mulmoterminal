import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import type { DataSourceKeyStatus } from "../../../../common/dataSourceKeys";
import type { KeyAnswer } from "../../../../src/components/settings/dataSourceKeysApi";

const api = vi.hoisted(() => ({
  loadDataSourceKeys: vi.fn<() => Promise<KeyAnswer>>(),
  saveDataSourceKey: vi.fn<(id: string, value: string) => Promise<KeyAnswer>>(),
  removeDataSourceKey: vi.fn<(id: string) => Promise<KeyAnswer>>(),
}));
vi.mock("../../../../src/components/settings/dataSourceKeysApi", () => api);

const DataSourcesSection = (await import("../../../../src/components/settings/DataSourcesSection.vue")).default;

const answer = (status: Omit<DataSourceKeyStatus, "id">): KeyAnswer => ({ ok: true, value: [{ id: "estat", ...status }] });

function deferred(): { promise: Promise<KeyAnswer>; resolve: (value: KeyAnswer) => void } {
  let resolve: (value: KeyAnswer) => void = () => undefined;
  const promise = new Promise<KeyAnswer>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const row = '[data-testid="data-source-estat"]';
const origin = '[data-testid="data-source-origin"]';
const removeButton = (wrapper: ReturnType<typeof mount>) => wrapper.findAll(`${row} button`).filter((button) => button.text() === "Remove");

beforeEach(() => {
  vi.clearAllMocks();
  api.loadDataSourceKeys.mockResolvedValue(answer({ origin: "none", saved: false }));
});

describe("DataSourcesSection", () => {
  it("hands the search over to the data-import skill", async () => {
    const wrapper = mount(DataSourcesSection);
    await flushPromises();
    await wrapper.get('[data-skill="mulmoterminal-data-import"]').trigger("click");
    expect(wrapper.emitted("launch-skill")).toEqual([["mulmoterminal-data-import"]]);
  });

  it("shows an unknown status, not 'Not set', when the first load fails, and can try again", async () => {
    api.loadDataSourceKeys.mockResolvedValueOnce({ ok: false, error: "the server did not answer" });
    const wrapper = mount(DataSourcesSection);
    await flushPromises();
    expect(wrapper.get(origin).text()).toBe("Status unknown");
    expect(removeButton(wrapper)).toHaveLength(0);
    api.loadDataSourceKeys.mockResolvedValueOnce(answer({ origin: "settings", saved: true }));
    await wrapper.get('[data-testid="data-sources-retry"]').trigger("click");
    await flushPromises();
    expect(wrapper.get(origin).text()).toBe("Saved here");
    expect(wrapper.find('[data-testid="data-sources-retry"]').exists()).toBe(false);
  });

  it("offers Remove for a saved key even while the environment variable overrides it", async () => {
    api.loadDataSourceKeys.mockResolvedValueOnce(answer({ origin: "env", saved: true }));
    const wrapper = mount(DataSourcesSection);
    await flushPromises();
    expect(removeButton(wrapper)).toHaveLength(1);
  });

  it("keeps a key typed while a save was in flight", async () => {
    const wrapper = mount(DataSourcesSection);
    await flushPromises();
    const pending = deferred();
    api.saveDataSourceKey.mockReturnValueOnce(pending.promise);
    const input = wrapper.get(`${row} input`);
    await input.setValue("first-key");
    await input.trigger("keydown.enter");
    await input.setValue("second-key");
    pending.resolve(answer({ origin: "settings", saved: true }));
    await flushPromises();
    expect(api.saveDataSourceKey).toHaveBeenCalledWith("estat", "first-key");
    expect(wrapper.get<HTMLInputElement>(`${row} input`).element.value).toBe("second-key");
  });

  it("clears the field after a save when nothing was typed meanwhile", async () => {
    const wrapper = mount(DataSourcesSection);
    await flushPromises();
    api.saveDataSourceKey.mockResolvedValueOnce(answer({ origin: "settings", saved: true }));
    const input = wrapper.get(`${row} input`);
    await input.setValue("only-key");
    await input.trigger("keydown.enter");
    await flushPromises();
    expect(wrapper.get<HTMLInputElement>(`${row} input`).element.value).toBe("");
  });

  it("does not save before the first load has answered, so that load cannot land on top of the save", async () => {
    const pending = deferred();
    api.loadDataSourceKeys.mockReturnValueOnce(pending.promise);
    const wrapper = mount(DataSourcesSection);
    const input = wrapper.get(`${row} input`);
    await input.setValue("early-key");
    await input.trigger("keydown.enter");
    expect(api.saveDataSourceKey).not.toHaveBeenCalled();
    pending.resolve(answer({ origin: "none", saved: false }));
    await flushPromises();
    expect(wrapper.get(origin).text()).toBe("Not set");
  });
});
