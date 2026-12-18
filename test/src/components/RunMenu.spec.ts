import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import RunMenu from "../../../src/components/RunMenu.vue";

// The menu is teleported to <body>; rendering it in place keeps it inside the wrapper these tests query.
const INLINE_TELEPORT = { stubs: { teleport: true } };

type Script = { index: number; label: string; command: string };

// /api/scripts echoes back a resolved cwd (the server may fall back from a bad
// path); the picked command must carry THAT cwd, not the requested one.
function mockFetch(scripts: Script[], cwd = "/home/me/proj") {
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ cwd, scripts }) })) as unknown as typeof fetch;
}

const SCRIPTS: Script[] = [
  { index: 0, label: "Dev server", command: "yarn dev" },
  { index: 1, label: "Unit tests", command: "yarn test" },
];

const mountMenu = async () => {
  const w = mount(RunMenu, { props: { cwd: "/proj" }, global: INLINE_TELEPORT });
  await flushPromises(); // scripts fetch up front (decides whether the button shows)
  return w;
};

describe("RunMenu", () => {
  beforeEach(() => mockFetch(SCRIPTS));

  it("shows the trigger once the project's scripts have loaded", async () => {
    const w = await mountMenu();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(true);
    expect(w.find('[role="menu"]').exists()).toBe(false); // closed until clicked
  });

  it("renders nothing when the project has no scripts (no file, no button)", async () => {
    mockFetch([]);
    const w = await mountMenu();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(false);
    expect(w.find('[role="menu"]').exists()).toBe(false);
  });

  it("does not fetch (no button) while cwd is unresolved, avoiding default-workspace scripts", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const w = mount(RunMenu, { props: { cwd: null }, global: INLINE_TELEPORT });
    await flushPromises();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(false);
  });

  it("lists the scripts when opened", async () => {
    const w = await mountMenu();
    await w.find('[aria-haspopup="menu"]').trigger("click");
    const items = w.findAll('[role="menuitem"]');
    expect(items).toHaveLength(2);
    expect(items[0].text()).toContain("Dev server");
  });

  it("closes when cwd changes and does not reappear pre-opened", async () => {
    const w = await mountMenu();
    await w.find('[aria-haspopup="menu"]').trigger("click");
    expect(w.find('[role="menu"]').exists()).toBe(true);

    await w.setProps({ cwd: null }); // unresolved → cleared + closed
    await flushPromises();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(false);

    await w.setProps({ cwd: "/proj2" }); // resolves again
    await flushPromises();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(true);
    expect(w.find('[role="menu"]').exists()).toBe(false); // not pre-opened
  });

  it("emits the picked script with the server-resolved cwd, then closes", async () => {
    const w = await mountMenu();
    await w.find('[aria-haspopup="menu"]').trigger("click");
    await w.findAll('[role="menuitem"]')[1].trigger("click");
    expect(w.emitted("run")?.[0]?.[0]).toEqual({ source: "script", index: 1, label: "Unit tests", cwd: "/home/me/proj" });
    expect(w.find('[role="menu"]').exists()).toBe(false); // closed after picking
  });

  // #4135: a script runs by its index in the file as it is NOW, so a remembered row whose index an
  // edit gave to another script must not be pickable before the fresh list replaces it.
  it("keeps a remembered list unpickable until the fresh one answers, then runs the fresh row", async () => {
    mockFetch([{ index: 0, label: "Build", command: "yarn build" }]);
    (await mountMenu()).unmount();
    let answer!: (value: unknown) => void;
    globalThis.fetch = vi.fn(() => new Promise((resolve) => (answer = resolve))) as unknown as typeof fetch;
    const w = mount(RunMenu, { props: { cwd: "/proj" }, global: INLINE_TELEPORT });
    await w.vm.$nextTick();
    expect(w.find('[aria-haspopup="menu"]').attributes("disabled")).toBeDefined();
    await w.find('[aria-haspopup="menu"]').trigger("click");
    expect(w.find('[role="menu"]').exists()).toBe(false);

    const reordered: Script[] = [
      { index: 0, label: "Deploy", command: "yarn deploy" },
      { index: 1, label: "Build", command: "yarn build" },
    ];
    answer({ ok: true, json: async () => ({ cwd: "/home/me/proj", scripts: reordered }) });
    await flushPromises();
    await w.find('[aria-haspopup="menu"]').trigger("click");
    await w.findAll('[role="menuitem"]')[1].trigger("click");
    expect(w.emitted("run")?.[0]?.[0]).toMatchObject({ index: 1, label: "Build" });
  });
});
