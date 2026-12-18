import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import SkillMenu from "../../../src/components/SkillMenu.vue";

// The menu is teleported to <body>; rendering it in place keeps it inside the wrapper these tests query.
const INLINE_TELEPORT = { stubs: { teleport: true } };

type Skill = { slug: string; description: string };

function mockFetch(skills: Skill[], cwd = "/home/me/proj") {
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ cwd, skills }) })) as unknown as typeof fetch;
}

const SKILLS: Skill[] = [
  { slug: "commit", description: "Write a commit message" },
  { slug: "review", description: "Review the current diff" },
];

const mountMenu = async () => {
  const w = mount(SkillMenu, { props: { cwd: "/proj" }, global: INLINE_TELEPORT });
  await flushPromises(); // skills fetch up front (decides whether the button shows)
  return w;
};

describe("SkillMenu", () => {
  beforeEach(() => mockFetch(SKILLS));

  it("shows the trigger once the project's skills have loaded", async () => {
    const w = await mountMenu();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(true);
    expect(w.find('[role="menu"]').exists()).toBe(false); // closed until clicked
  });

  it("renders nothing when the project has no skills (no skills, no button)", async () => {
    mockFetch([]);
    const w = await mountMenu();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(false);
    expect(w.find('[role="menu"]').exists()).toBe(false);
  });

  it("does not fetch (no button) while cwd is unresolved, avoiding default-workspace skills", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const w = mount(SkillMenu, { props: { cwd: null }, global: INLINE_TELEPORT });
    await flushPromises();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(false);
  });

  it("lists the skills when opened, with the description as tooltip", async () => {
    const w = await mountMenu();
    await w.find('[aria-haspopup="menu"]').trigger("click");
    const items = w.findAll('[role="menuitem"]');
    expect(items).toHaveLength(2);
    expect(items[0].text()).toContain("commit");
    expect(items[0].attributes("data-tip")).toBe("Write a commit message");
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

  it("emits the picked skill's slug, then closes", async () => {
    const w = await mountMenu();
    await w.find('[aria-haspopup="menu"]').trigger("click");
    await w.findAll('[role="menuitem"]')[1].trigger("click");
    expect(w.emitted("skill")?.[0]?.[0]).toBe("review");
    expect(w.find('[role="menu"]').exists()).toBe(false); // closed after picking
  });

  // #4135: coming back to a directory shows the button at once, before the fresh read answers.
  it("shows the button for a directory read before without waiting for the fresh read", async () => {
    (await mountMenu()).unmount();
    globalThis.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
    const w = mount(SkillMenu, { props: { cwd: "/proj" }, global: INLINE_TELEPORT });
    await w.vm.$nextTick();
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(true);
  });
});
