// #3635. The section lists the launcher's directories grouped by block, and a click saves exactly the
// writes orderPriorityMoves.ts decides — each as a local-by-default edit of that one key.
import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { i18n } from "../../../../src/i18n";
import type { DirConfigEdit } from "../../../../common/dirConfigForm";

// The `dir-config` channel the server publishes after every write, captured so a spec can send one.
const pubsub = vi.hoisted(() => ({ dirConfig: null as ((data: unknown) => void) | null }));
vi.mock("../../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, handler: (data: unknown) => void) => {
      if (channel === "dir-config") pubsub.dirConfig = handler;
      return () => {};
    },
    onReconnect: () => () => {},
  }),
}));

// The server's answer to a save is the directory as it now is: the rank it was given, or none.
const saved = vi.hoisted(() => ({ calls: [] as [string, DirConfigEdit][], refuseCall: -1 }));
vi.mock("../../../../src/components/dirConfigEditApi", () => ({
  saveDirConfigEdit: async (cwd: string, edit: DirConfigEdit) => {
    saved.calls.push([cwd, edit]);
    if (saved.calls.length - 1 === saved.refuseCall) return { ok: false, failure: { kind: "failed" } };
    return { ok: true, detail: { formValues: edit.set.orderPriority === undefined ? {} : { orderPriority: edit.set.orderPriority } } };
  },
}));

const DirOrderSection = (await import("../../../../src/components/settings/DirOrderSection.vue")).default;

// What GET /api/dir-config answers. Saves do not change it: the shared read is deliberately left
// behind, which is the gap between a save and the invalidation re-read the section must cover.
const RANKS: Record<string, number> = { "/r/mt": 20, "/r/mt5": 60, "/r/mt6": 65, "/r/orion": 2000, "/slow/a": 900 };
const gates = vi.hoisted(() => new Map<string, () => void>());
// Directories whose NEXT read waits on its gate.
const held = vi.hoisted(() => new Set<string>());

globalThis.fetch = vi.fn(async (url: string) => {
  const cwd = new URL(String(url), "https://x.invalid").searchParams.get("cwd") ?? "";
  if (cwd.startsWith("/slow/") || held.has(cwd)) await new Promise<void>((resolve) => gates.set(cwd, resolve));
  if (cwd.startsWith("/fail/")) return { ok: false, json: async () => ({}) };
  const priority = RANKS[cwd];
  return { ok: true, json: async () => (priority === undefined ? {} : { orderPriority: priority }) };
}) as unknown as typeof fetch;

afterEach(() => {
  saved.calls.length = 0;
  saved.refuseCall = -1;
});

// Most recently used first, as the launcher stores them — not the order the section shows.
const PATHS = ["/r/lab", "/r/orion", "/r/mt6", "/r/mt", "/r/mt5"];

async function mountSection(paths: string[] = PATHS) {
  const wrapper = mount(DirOrderSection, { props: { paths }, global: { plugins: [i18n] } });
  await flushPromises();
  return wrapper;
}

type Section = Awaited<ReturnType<typeof mountSection>>;
const rowOf = (wrapper: Section, dir: string) => wrapper.get(`[data-testid="dir-order-row"][data-dir="${dir}"]`);
const valueOf = (wrapper: Section, dir: string) => rowOf(wrapper, dir).find('[data-testid="dir-order-value"]').text();
const isDisabled = (wrapper: Section, dir: string, control: string) =>
  rowOf(wrapper, dir).get(`[data-testid="${control}"]`).attributes("disabled") !== undefined;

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
    expect(isDisabled(wrapper, "/r/mt", "dir-order-up")).toBe(true);
    expect(isDisabled(wrapper, "/r/mt6", "dir-order-down")).toBe(true);
    expect(isDisabled(wrapper, "/r/mt5", "dir-order-up")).toBe(false);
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

  it("shows what the save answered before the shared read catches up, and moves from that", async () => {
    const wrapper = await mountSection();
    await rowOf(wrapper, "/r/mt6").get('[data-testid="dir-order-up"]').trigger("click");
    await flushPromises();
    expect([valueOf(wrapper, "/r/mt6"), valueOf(wrapper, "/r/mt5")]).toEqual(["60", "65"]);
    // mt6 now sits where mt5 was, so its own "up" swaps with mt at 20 — not with mt5 again.
    saved.calls.length = 0;
    await rowOf(wrapper, "/r/mt6").get('[data-testid="dir-order-up"]').trigger("click");
    await flushPromises();
    expect(saved.calls.map(([cwd, edit]) => [cwd, edit.set.orderPriority])).toEqual([
      ["/r/mt6", 20],
      ["/r/mt", 60],
    ]);
  });

  it("adds an unset directory at the end of the chosen block", async () => {
    const wrapper = await mountSection();
    await rowOf(wrapper, "/r/lab").get('[data-testid="dir-order-add"]').setValue("2");
    await flushPromises();
    expect(saved.calls).toEqual([["/r/lab", { set: { orderPriority: 2010 }, unset: [], newKeysTo: "local" }]]);
  });

  it("puts the first write back when the second is refused, and says so", async () => {
    saved.refuseCall = 1;
    const wrapper = await mountSection();
    await rowOf(wrapper, "/r/mt6").get('[data-testid="dir-order-up"]').trigger("click");
    await flushPromises();
    expect(saved.calls.map(([cwd, edit]) => [cwd, edit.set.orderPriority])).toEqual([
      ["/r/mt6", 60],
      ["/r/mt5", 65],
      ["/r/mt6", 65],
    ]);
    expect([valueOf(wrapper, "/r/mt6"), valueOf(wrapper, "/r/mt5")]).toEqual(["65", "60"]);
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);
  });

  it("offers no control until every directory has been read", async () => {
    const wrapper = await mountSection(["/slow/a", "/slow/b"]);
    expect(isDisabled(wrapper, "/slow/b", "dir-order-add")).toBe(true);
    gates.get("/slow/a")?.();
    gates.get("/slow/b")?.();
    await flushPromises();
    expect(isDisabled(wrapper, "/slow/b", "dir-order-add")).toBe(false);
    await rowOf(wrapper, "/slow/b").get('[data-testid="dir-order-add"]').setValue("0");
    await flushPromises();
    expect(saved.calls).toEqual([["/slow/b", { set: { orderPriority: 910 }, unset: [], newKeysTo: "local" }]]);
  });

  it("treats a directory whose read failed as unread, not as unranked", async () => {
    const wrapper = await mountSection(["/fail/a", "/r/mt"]);
    expect(isDisabled(wrapper, "/fail/a", "dir-order-add")).toBe(true);
    expect(isDisabled(wrapper, "/r/mt", "dir-order-block-select")).toBe(true);
  });

  it("locks again while a directory is being re-read after someone else's write", async () => {
    const wrapper = await mountSection();
    expect(isDisabled(wrapper, "/r/mt5", "dir-order-up")).toBe(false);
    held.add("/r/mt");
    pubsub.dirConfig?.({ cwd: "/r/mt" });
    await flushPromises();
    expect(isDisabled(wrapper, "/r/mt5", "dir-order-up")).toBe(true);
    held.delete("/r/mt");
    gates.get("/r/mt")?.();
    await flushPromises();
    expect(isDisabled(wrapper, "/r/mt5", "dir-order-up")).toBe(false);
  });

  it("names the directory in every control, so two rows never share a name", async () => {
    const wrapper = await mountSection();
    const names = wrapper.findAll("button[aria-label], select[aria-label]").map((control) => control.attributes("aria-label"));
    expect(new Set(names).size).toBe(names.length);
    expect(rowOf(wrapper, "/r/mt5").get('[data-testid="dir-order-up"]').attributes("aria-label")).toContain("mt5");
  });
});
