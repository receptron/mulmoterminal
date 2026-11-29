// #3635. The section lists the launcher's directories grouped by block, and a click saves exactly the
// writes orderPriorityMoves.ts decides — each as a local-by-default edit of that one key.
import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { i18n } from "../../../../src/i18n";
import type { DirConfigEdit } from "../../../../common/dirConfigForm";

vi.mock("../../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

const saved = vi.hoisted(() => ({ calls: [] as [string, DirConfigEdit][], ok: true }));
vi.mock("../../../../src/components/dirConfigEditApi", () => ({
  saveDirConfigEdit: async (cwd: string, edit: DirConfigEdit) => {
    saved.calls.push([cwd, edit]);
    return saved.ok ? { ok: true, detail: {} } : { ok: false, failure: { kind: "failed" } };
  },
}));

const DirOrderSection = (await import("../../../../src/components/settings/DirOrderSection.vue")).default;

const RANKS: Record<string, number> = { "/r/mt": 20, "/r/mt5": 60, "/r/mt6": 65, "/r/orion": 2000 };

globalThis.fetch = vi.fn(async (url: string) => {
  const cwd = new URL(String(url), "https://x.invalid").searchParams.get("cwd") ?? "";
  const priority = RANKS[cwd];
  return { ok: true, json: async () => (priority === undefined ? {} : { orderPriority: priority }) };
}) as unknown as typeof fetch;

afterEach(() => {
  saved.calls.length = 0;
  saved.ok = true;
});

// Most recently used first, as the launcher stores them — not the order the section shows.
const PATHS = ["/r/lab", "/r/orion", "/r/mt6", "/r/mt", "/r/mt5"];

async function mountSection() {
  const wrapper = mount(DirOrderSection, { props: { paths: PATHS }, global: { plugins: [i18n] } });
  await flushPromises();
  return wrapper;
}

const rowOf = (wrapper: Awaited<ReturnType<typeof mountSection>>, dir: string) => wrapper.get(`[data-testid="dir-order-row"][data-dir="${dir}"]`);

describe("DirOrderSection", () => {
  it("shows the directories in launcher order, by block, with unset ones last", async () => {
    const wrapper = await mountSection();
    const blocks = wrapper
      .findAll('[data-testid="dir-order-block"]')
      .map((b) => b.findAll('[data-testid="dir-order-row"]').map((r) => r.attributes("data-dir")));
    expect(blocks).toEqual([["/r/mt", "/r/mt5", "/r/mt6"], ["/r/orion"]]);
    expect(wrapper.get('[data-testid="dir-order-unset"]').text()).toContain("/r/lab");
  });

  it("disables moves that would cross a block edge", async () => {
    const wrapper = await mountSection();
    expect(rowOf(wrapper, "/r/mt").get('[data-testid="dir-order-up"]').attributes("disabled")).toBeDefined();
    expect(rowOf(wrapper, "/r/mt6").get('[data-testid="dir-order-down"]').attributes("disabled")).toBeDefined();
    expect(rowOf(wrapper, "/r/mt5").get('[data-testid="dir-order-up"]').attributes("disabled")).toBeUndefined();
  });

  it("saves a swap as two single-key edits that go to the local file when new", async () => {
    const wrapper = await mountSection();
    await rowOf(wrapper, "/r/mt6").get('[data-testid="dir-order-up"]').trigger("click");
    await flushPromises();
    expect(saved.calls).toEqual([
      ["/r/mt6", { set: { orderPriority: 60 }, unset: [], newKeysTo: "local" }],
      ["/r/mt5", { set: { orderPriority: 65 }, unset: [], newKeysTo: "local" }],
    ]);
  });

  it("adds an unset directory at the end of the chosen block", async () => {
    const wrapper = await mountSection();
    await rowOf(wrapper, "/r/lab").get('[data-testid="dir-order-add"]').setValue("2");
    await flushPromises();
    expect(saved.calls).toEqual([["/r/lab", { set: { orderPriority: 2010 }, unset: [], newKeysTo: "local" }]]);
  });

  it("stops after a failed write and says so", async () => {
    saved.ok = false;
    const wrapper = await mountSection();
    await rowOf(wrapper, "/r/mt6").get('[data-testid="dir-order-up"]').trigger("click");
    await flushPromises();
    expect(saved.calls).toHaveLength(1);
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);
  });
});
