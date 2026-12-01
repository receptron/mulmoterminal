// Settings → Installed plugins (#3642, PR3): the list shows what loaded, Check shows the plan without
// installing, Install sends exactly the checked file back, and every change ends in "restart".
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import InstalledPluginsSection from "../../../../src/components/settings/InstalledPluginsSection.vue";
import { INSTALLED_PLUGIN_ROUTES, INSTALLED_PLUGINS_CHANGED_CHANNEL } from "../../../../common/installedPlugins";

// The server's "read the ledger again" announcement, delivered by hand.
const listeners = new Map<string, () => void>();
const reconnects = new Set<() => void>();
vi.mock("../../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, callback: () => void) => {
      listeners.set(channel, callback);
      return () => listeners.delete(channel);
    },
    onReconnect: (callback: () => void) => {
      reconnects.add(callback);
      return () => reconnects.delete(callback);
    },
  }),
}));

const PLAN = {
  name: "p",
  version: "2.0.0",
  source: "npm:p@2.0.0",
  tgz: "p-2.0.0-0123456789ab.tgz",
  replaces: { version: "1.0.0", source: "npm:p@1.0.0", tgz: "p-1.0.0-aaaaaaaaaaaa.tgz", installedAt: "2026-11-30T00:00:00.000Z" },
};
const ROW = { name: "p", version: "1.0.0", source: "npm:p@1.0.0", installedAt: "2026-11-30T00:00:00.000Z", toolName: "pTool" };

let rows: unknown[];
let ledgerAnswer: { status: number; body: unknown } | null;
let installAnswer: { status: number; body: unknown };
const sent: { url: string; body: unknown }[] = [];
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

async function route(input: RequestInfo | URL, init?: RequestInit) {
  const url = String(input);
  const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined;
  sent.push({ url, body });
  if (url === INSTALLED_PLUGIN_ROUTES.ledger)
    return ledgerAnswer ? reply(ledgerAnswer.status, ledgerAnswer.body) : reply(200, { ledgerPath: "/w/plugins/plugins.json", plugins: rows });
  if (url === INSTALLED_PLUGIN_ROUTES.plan) return reply(200, { plan: PLAN });
  if (url === INSTALLED_PLUGIN_ROUTES.install) return reply(installAnswer.status, installAnswer.body);
  if (url === INSTALLED_PLUGIN_ROUTES.uninstall) return reply(200, { removed: "p" });
  return reply(404, { error: "no route" });
}

beforeEach(() => {
  sent.length = 0;
  rows = [ROW, { ...ROW, name: "q", source: null, toolName: null }];
  installAnswer = { status: 200, body: { entry: {}, replaced: null } };
  ledgerAnswer = null;
  globalThis.fetch = vi.fn(route) as unknown as typeof fetch;
});

const mountSection = async () => {
  const wrapper = mount(InstalledPluginsSection);
  await flushPromises();
  return wrapper;
};

describe("Installed plugins section", () => {
  it("lists each entry with the tool it offers, or says it is not loaded", async () => {
    const wrapper = await mountSection();
    const text = wrapper.get('[data-testid="installed-plugins-list"]').text();
    expect(text).toContain("p@1.0.0");
    expect(text).toContain("pTool");
    expect(text).toContain("not loaded: a running MulmoTerminal loads it within a moment");
    expect(text).toContain("source not recorded");
    expect(wrapper.text()).toContain("/w/plugins/plugins.json");
  });

  it("hands making a new plugin to the skill that builds one", async () => {
    const wrapper = await mountSection();
    await wrapper.get('[data-skill="mulmoterminal-plugin-create"]').trigger("click");
    expect(wrapper.emitted("launch-skill")).toEqual([["mulmoterminal-plugin-create"]]);
    wrapper.unmount();
  });

  it("checks without installing, then installs the exact file it showed", async () => {
    const wrapper = await mountSection();
    await wrapper.get('[data-testid="installed-plugins-source"]').setValue("  p  ");
    await wrapper.get('[data-testid="installed-plugins-check"]').trigger("click");
    await flushPromises();
    expect(sent.find((call) => call.url === INSTALLED_PLUGIN_ROUTES.plan)?.body).toEqual({ source: "p" });
    expect(sent.some((call) => call.url === INSTALLED_PLUGIN_ROUTES.install)).toBe(false);
    expect(wrapper.get('[data-testid="installed-plugins-plan"]').text()).toContain("replaces the installed 1.0.0");
    await wrapper.get('[data-testid="installed-plugins-install"]').trigger("click");
    await flushPromises();
    // What was typed, not the plan's ledger label: core does not parse `npm:p@2.0.0` as a source.
    expect(sent.find((call) => call.url === INSTALLED_PLUGIN_ROUTES.install)?.body).toEqual({ source: "p", plan: PLAN });
    expect(wrapper.find('[data-testid="installed-plugins-plan"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="installed-plugins-restart"]').exists()).toBe(true);
  });

  it("shows the server's reason when the bytes changed, with the plan as it is now, and asks for no restart", async () => {
    installAnswer = { status: 409, body: { error: "The package changed since it was checked", plan: { ...PLAN, tgz: "p-2.0.0-ffffffffffff.tgz" } } };
    const wrapper = await mountSection();
    await wrapper.get('[data-testid="installed-plugins-source"]').setValue("p");
    await wrapper.get('[data-testid="installed-plugins-check"]').trigger("click");
    await flushPromises();
    await wrapper.get('[data-testid="installed-plugins-install"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="installed-plugins-error"]').text()).toContain("changed since it was checked");
    expect(wrapper.find('[data-testid="installed-plugins-plan"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="installed-plugins-restart"]').exists()).toBe(false);
    // The plan now shown is the server's, unchecked: Install waits for another Check, which enables it again.
    expect(wrapper.get('[data-testid="installed-plugins-install"]').attributes("disabled")).toBeDefined();
    installAnswer = { status: 200, body: { entry: {}, replaced: null } };
    await wrapper.get('[data-testid="installed-plugins-check"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="installed-plugins-install"]').attributes("disabled")).toBeUndefined();
  });

  it("withdraws the plan when the source is edited after Check, and keeps it for the same source re-typed", async () => {
    const wrapper = await mountSection();
    const field = wrapper.get('[data-testid="installed-plugins-source"]');
    await field.setValue("p");
    await wrapper.get('[data-testid="installed-plugins-check"]').trigger("click");
    await flushPromises();
    await field.setValue("  p ");
    expect(wrapper.find('[data-testid="installed-plugins-plan"]').exists()).toBe(true);
    await field.setValue("q");
    expect(wrapper.find('[data-testid="installed-plugins-plan"]').exists()).toBe(false);
    expect(sent.some((call) => call.url === INSTALLED_PLUGIN_ROUTES.install)).toBe(false);
  });

  it("removes only after the question is answered yes", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const wrapper = await mountSection();
    const removeButton = () => wrapper.get('[data-testid="installed-plugins-list"] button');
    await removeButton().trigger("click");
    await flushPromises();
    expect(sent.some((call) => call.url === INSTALLED_PLUGIN_ROUTES.uninstall)).toBe(false);
    await removeButton().trigger("click");
    await flushPromises();
    expect(sent.find((call) => call.url === INSTALLED_PLUGIN_ROUTES.uninstall)?.body).toEqual({ name: "p" });
    expect(wrapper.find('[data-testid="installed-plugins-restart"]').exists()).toBe(true);
    confirm.mockRestore();
  });

  it("shows a ledger it could not read as an error, not as an empty list", async () => {
    ledgerAnswer = { status: 422, body: { error: "plugins.json is not valid JSON" } };
    const wrapper = await mountSection();
    expect(wrapper.get('[data-testid="installed-plugins-error"]').text()).toContain("not valid JSON");
    expect(wrapper.find('[data-testid="installed-plugins-empty"]').exists()).toBe(false);
  });

  it("keeps the reason a reload failed after a change that succeeded, with the restart notice", async () => {
    const wrapper = await mountSection();
    await wrapper.get('[data-testid="installed-plugins-source"]').setValue("p");
    await wrapper.get('[data-testid="installed-plugins-check"]').trigger("click");
    await flushPromises();
    ledgerAnswer = { status: 422, body: { error: "plugins.json is not valid JSON" } };
    await wrapper.get('[data-testid="installed-plugins-install"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="installed-plugins-error"]').text()).toContain("not valid JSON");
    expect(wrapper.find('[data-testid="installed-plugins-restart"]').exists()).toBe(true);
  });

  it("does not let a slow first list read put an older list back after an install", async () => {
    let answerFirst: () => void = () => undefined;
    const firstRead = new Promise<void>((resolve) => {
      answerFirst = resolve;
    });
    let reads = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === INSTALLED_PLUGIN_ROUTES.ledger && reads++ === 0) {
        await firstRead;
        return reply(200, { ledgerPath: "/w/plugins/plugins.json", plugins: [] });
      }
      return route(input, init);
    }) as unknown as typeof fetch;
    const wrapper = mount(InstalledPluginsSection);
    await wrapper.get('[data-testid="installed-plugins-source"]').setValue("p");
    await wrapper.get('[data-testid="installed-plugins-check"]').trigger("click");
    await flushPromises();
    await wrapper.get('[data-testid="installed-plugins-install"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="installed-plugins-list"]').text()).toContain("p@1.0.0");
    answerFirst();
    await flushPromises();
    expect(wrapper.get('[data-testid="installed-plugins-list"]').text()).toContain("p@1.0.0");
  });

  it("says there are none for an empty ledger", async () => {
    rows = [];
    const wrapper = await mountSection();
    expect(wrapper.find('[data-testid="installed-plugins-empty"]').exists()).toBe(true);
  });
});

describe("Installed plugins section and the server reading the ledger again (#3714)", () => {
  beforeEach(() => {
    sent.length = 0;
    rows = [{ ...ROW, toolName: null }];
    ledgerAnswer = null;
    globalThis.fetch = vi.fn(route) as unknown as typeof fetch;
  });

  it("reads the list again when the server says it reloaded, so a row stops saying it is not loaded", async () => {
    const wrapper = await mountSection();
    expect(wrapper.text()).toContain("not loaded");
    rows = [ROW];
    listeners.get(INSTALLED_PLUGINS_CHANGED_CHANNEL)?.();
    await flushPromises();
    expect(sent.filter((request) => request.url === INSTALLED_PLUGIN_ROUTES.ledger)).toHaveLength(2);
    expect(wrapper.text()).not.toContain("not loaded");
    expect(wrapper.text()).toContain("pTool");
  });

  it("stops listening when it is closed", async () => {
    const wrapper = await mountSection();
    expect(listeners.has(INSTALLED_PLUGINS_CHANGED_CHANNEL)).toBe(true);
    expect(reconnects.size).toBe(1);
    wrapper.unmount();
    expect(listeners.has(INSTALLED_PLUGINS_CHANGED_CHANNEL)).toBe(false);
    expect(reconnects.size).toBe(0);
  });

  it("reads the list again after the socket reconnects, since a change made meanwhile sent no event", async () => {
    const wrapper = await mountSection();
    rows = [ROW];
    reconnects.forEach((callback) => callback());
    await flushPromises();
    expect(wrapper.text()).toContain("pTool");
    wrapper.unmount();
  });

  it("clears a failed list read once a later read succeeds, and records a new read failure", async () => {
    ledgerAnswer = { status: 422, body: { error: "ledger unreadable" } };
    const wrapper = await mountSection();
    expect(wrapper.find('[data-testid="installed-plugins-error"]').text()).toContain("ledger unreadable");
    ledgerAnswer = null;
    rows = [ROW];
    listeners.get(INSTALLED_PLUGINS_CHANGED_CHANNEL)?.();
    await flushPromises();
    expect(wrapper.find('[data-testid="installed-plugins-error"]').exists()).toBe(false);
    ledgerAnswer = { status: 422, body: { error: "unreadable again" } };
    listeners.get(INSTALLED_PLUGINS_CHANGED_CHANNEL)?.();
    await flushPromises();
    expect(wrapper.find('[data-testid="installed-plugins-error"]').text()).toContain("unreadable again");
    wrapper.unmount();
  });
});
