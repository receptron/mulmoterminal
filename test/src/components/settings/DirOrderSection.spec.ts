// #3635. The section lists the launcher's directories grouped by block, and a click saves exactly the
// writes orderPriorityMoves.ts decides — each as a local-by-default edit of that one key.
import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { i18n } from "../../../../src/i18n";
import { invalidateDirConfig } from "../../../../src/composables/useDirConfig";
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

// The directories' files: what GET /api/dir-config reads and what a save changes.
const INITIAL: Record<string, number> = { "/r/mt": 20, "/r/mt5": 60, "/r/mt6": 65, "/r/orion": 2000, "/slow/a": 900 };
const disk = vi.hoisted(() => ({ ranks: {} as Record<string, number>, refuseCall: -1, calls: [] as [string, DirConfigEdit][], failing: new Set<string>() }));
disk.ranks = { ...INITIAL };

vi.mock("../../../../src/components/dirConfigEditApi", () => ({
  saveDirConfigEdit: async (cwd: string, edit: DirConfigEdit) => {
    disk.calls.push([cwd, edit]);
    if (disk.calls.length - 1 === disk.refuseCall) return { ok: false, failure: { kind: "failed" } };
    const rank = edit.set.orderPriority;
    disk.ranks = Object.fromEntries([...Object.entries(disk.ranks).filter(([key]) => key !== cwd), ...(typeof rank === "number" ? [[cwd, rank]] : [])]);
    return { ok: true, detail: {} };
  },
}));

const DirOrderSection = (await import("../../../../src/components/settings/DirOrderSection.vue")).default;

const gates = vi.hoisted(() => new Map<string, () => void>());
// Directories whose NEXT read waits on its gate.
const held = vi.hoisted(() => new Set<string>());

globalThis.fetch = vi.fn(async (url: string) => {
  const cwd = new URL(String(url), "https://x.invalid").searchParams.get("cwd") ?? "";
  if (cwd.startsWith("/slow/") || held.has(cwd)) await new Promise<void>((resolve) => gates.set(cwd, resolve));
  if (cwd.startsWith("/fail/") || disk.failing.has(cwd)) return { ok: false, json: async () => ({}) };
  const priority = disk.ranks[cwd];
  return { ok: true, json: async () => (priority === undefined ? {} : { orderPriority: priority }) };
}) as unknown as typeof fetch;

// Most recently used first, as the launcher stores them — not the order the section shows.
const PATHS = ["/r/lab", "/r/orion", "/r/mt6", "/r/mt", "/r/mt5"];

afterEach(() => {
  disk.calls.length = 0;
  disk.refuseCall = -1;
  disk.failing.clear();
  held.clear();
  disk.ranks = { ...INITIAL };
  // The read cache is per module: drop it so each case reads the files it set up.
  [...PATHS, "/slow/a", "/slow/b", "/fail/a", "/r/flaky"].forEach(invalidateDirConfig);
});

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
const clickUp = async (wrapper: Section, dir: string) => {
  await rowOf(wrapper, dir).get('[data-testid="dir-order-up"]').trigger("click");
  await flushPromises();
};
const savedRanks = () => disk.calls.map(([cwd, edit]) => [cwd, edit.set.orderPriority]);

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
    await clickUp(wrapper, "/r/mt6");
    expect(disk.calls).toEqual([
      ["/r/mt6", { set: { orderPriority: 60 }, unset: [], newKeysTo: "local" }],
      ["/r/mt5", { set: { orderPriority: 65 }, unset: [], newKeysTo: "local" }],
    ]);
  });

  it("re-reads what it wrote and moves from that, never from the ranks it replaced", async () => {
    const wrapper = await mountSection();
    await clickUp(wrapper, "/r/mt6");
    expect([valueOf(wrapper, "/r/mt6"), valueOf(wrapper, "/r/mt5")]).toEqual(["60", "65"]);
    disk.calls.length = 0;
    // mt6 now sits where mt5 was, so its own "up" swaps with mt at 20 — not with mt5 again.
    await clickUp(wrapper, "/r/mt6");
    expect(savedRanks()).toEqual([
      ["/r/mt6", 20],
      ["/r/mt", 60],
    ]);
  });

  it("stays locked until the re-read of its own write lands", async () => {
    const wrapper = await mountSection();
    held.add("/r/mt5");
    await clickUp(wrapper, "/r/mt6");
    expect(isDisabled(wrapper, "/r/mt", "dir-order-down")).toBe(true);
    gates.get("/r/mt5")?.();
    await flushPromises();
    expect(isDisabled(wrapper, "/r/mt", "dir-order-down")).toBe(false);
  });

  it("adds an unset directory at the end of the chosen block", async () => {
    const wrapper = await mountSection();
    await rowOf(wrapper, "/r/lab").get('[data-testid="dir-order-add"]').setValue("2");
    await flushPromises();
    expect(disk.calls).toEqual([["/r/lab", { set: { orderPriority: 2010 }, unset: [], newKeysTo: "local" }]]);
  });

  it("puts the first write back when the second is refused, and says so", async () => {
    disk.refuseCall = 1;
    const wrapper = await mountSection();
    await clickUp(wrapper, "/r/mt6");
    expect(savedRanks()).toEqual([
      ["/r/mt6", 60],
      ["/r/mt5", 65],
      ["/r/mt6", 65],
    ]);
    expect([disk.ranks["/r/mt6"], disk.ranks["/r/mt5"]]).toEqual([65, 60]);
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
    expect(disk.calls).toEqual([["/slow/b", { set: { orderPriority: 910 }, unset: [], newKeysTo: "local" }]]);
  });

  it("does not trust a cached value while that directory's re-read is still on its way", async () => {
    const first = await mountSection();
    held.add("/r/mt");
    pubsub.dirConfig?.({ cwd: "/r/mt" });
    await flushPromises();
    first.unmount();
    // Opened again mid re-read: the old rank is painted, but nothing may move from it yet.
    const second = await mountSection();
    expect(isDisabled(second, "/r/mt5", "dir-order-up")).toBe(true);
    gates.get("/r/mt")?.();
    await flushPromises();
    expect(isDisabled(second, "/r/mt5", "dir-order-up")).toBe(false);
  });

  it("locks again while a directory is being re-read after someone else's write", async () => {
    const wrapper = await mountSection();
    expect(isDisabled(wrapper, "/r/mt5", "dir-order-up")).toBe(false);
    held.add("/r/mt");
    pubsub.dirConfig?.({ cwd: "/r/mt" });
    await flushPromises();
    expect(isDisabled(wrapper, "/r/mt5", "dir-order-up")).toBe(true);
    gates.get("/r/mt")?.();
    await flushPromises();
    expect(isDisabled(wrapper, "/r/mt5", "dir-order-up")).toBe(false);
  });

  it("says which directory could not be read, and retrying reads it again", async () => {
    disk.failing.add("/r/flaky");
    const wrapper = await mountSection(["/r/flaky", "/r/mt"]);
    expect(isDisabled(wrapper, "/r/mt", "dir-order-block-select")).toBe(true);
    expect(wrapper.get('[data-testid="dir-order-read-failed"]').text()).toContain("flaky");
    disk.failing.delete("/r/flaky");
    await wrapper.get('[data-testid="dir-order-retry"]').trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-testid="dir-order-read-failed"]').exists()).toBe(false);
    expect(isDisabled(wrapper, "/r/mt", "dir-order-block-select")).toBe(false);
  });

  it("names the directory in every control, so two rows never share a name", async () => {
    const wrapper = await mountSection();
    const names = wrapper.findAll("button[aria-label], select[aria-label]").map((control) => control.attributes("aria-label"));
    expect(new Set(names).size).toBe(names.length);
    expect(rowOf(wrapper, "/r/mt5").get('[data-testid="dir-order-up"]').attributes("aria-label")).toContain("mt5");
  });
});
