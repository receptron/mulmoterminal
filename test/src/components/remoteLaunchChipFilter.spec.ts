// @vitest-environment jsdom
// The remote launch form's directory chips get the local form's filter box (#4201), and its rows
// follow the local form's order.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import RemoteLaunchForm from "../../../src/components/RemoteLaunchForm.vue";
import { PRESET_FILTER_MIN_CHIPS } from "../../../src/components/presetFilter";
import type { RemoteHostSummary } from "../../../common/remoteHosts";

const HOST: RemoteHostSummary = { id: "lx", label: "Linux box", state: "reachable", version: "1.0.0" };
const WORKSPACE = "/home/u/ws";
let presets: { label: string; path: string }[] = [];

beforeEach(() => {
  presets = [];
  globalThis.fetch = vi.fn(async (url: string) => {
    if (String(url).endsWith("/dirs")) return { ok: true, status: 200, json: async () => ({ cwd: WORKSPACE, presets }) };
    if (String(url).startsWith("/remote/lx/api/worktrees")) return { ok: true, json: async () => ({ isGit: false, worktrees: [] }) };
    return { ok: true, json: async () => ({ cwd: WORKSPACE, sessions: [] }) };
  }) as unknown as typeof fetch;
});

// `count` chips in all, the workspace chip counted; one is reachable only through its path, one only
// through its label.
const presetsFor = (count: number) =>
  Array.from({ length: count - 1 }, (_, i) => {
    if (i === 3) return { label: "api", path: "/home/u/clients/acme/api" };
    if (i === 4) return { label: "billing", path: "/home/u/src/b2" };
    return { label: `proj-${i}`, path: `/home/u/src/proj-${i}` };
  });

const mountForm = async (count: number) => {
  presets = presetsFor(count);
  const w = mount(RemoteLaunchForm, { props: { host: HOST }, attachTo: document.body });
  await flushPromises();
  return w;
};
const filterBox = (w: VueWrapper) => w.find('[data-testid="remote-chip-filter"]');
const chipPaths = (w: VueWrapper) => w.findAll('[data-testid="remote-dir-chip"]').map((chip) => chip.attributes("data-tip"));
const typeInto = async (w: VueWrapper, text: string) => {
  (filterBox(w).element as HTMLInputElement).value = text;
  await filterBox(w).trigger("input");
};

describe("the remote launch form's chip filter", () => {
  it("shows no box below the minimum, the workspace chip counted", async () => {
    const w = await mountForm(PRESET_FILTER_MIN_CHIPS - 1);
    expect(chipPaths(w)).toHaveLength(PRESET_FILTER_MIN_CHIPS - 1);
    expect(filterBox(w).exists()).toBe(false);
    w.unmount();
  });

  it("narrows on every key by label or path, and says so when nothing matches", async () => {
    const w = await mountForm(PRESET_FILTER_MIN_CHIPS);
    expect(chipPaths(w)).toHaveLength(PRESET_FILTER_MIN_CHIPS);

    await typeInto(w, "cl");
    expect(chipPaths(w)).toEqual(["/home/u/clients/acme/api"]);
    await typeInto(w, "billing");
    expect(chipPaths(w)).toEqual(["/home/u/src/b2"]);
    expect(w.find('[data-testid="remote-chip-nomatch"]').exists()).toBe(false);

    // A region mounted with its text already in it is not announced, so it must already be there.
    const status = () => w.find('[data-testid="remote-chip-status"]');
    expect(status().attributes("role")).toBe("status");
    expect(status().text()).toBe("");
    const region = status().element;

    await typeInto(w, "zzz");
    expect(chipPaths(w)).toEqual([]);
    expect(w.find('[data-testid="remote-chip-nomatch"]').attributes("aria-hidden")).toBe("true");
    expect(status().element).toBe(region);
    expect(status().text()).toBe(w.find('[data-testid="remote-chip-nomatch"]').text());

    await typeInto(w, "");
    expect(chipPaths(w)).toHaveLength(PRESET_FILTER_MIN_CHIPS);
    w.unmount();
  });

  it("follows the box while an IME composition is still open", async () => {
    const w = await mountForm(PRESET_FILTER_MIN_CHIPS);
    await filterBox(w).trigger("compositionstart");
    await typeInto(w, "acme");
    expect(chipPaths(w)).toEqual(["/home/u/clients/acme/api"]);
    w.unmount();
  });

  it("fills the directory from a chip in the narrowed list", async () => {
    const w = await mountForm(PRESET_FILTER_MIN_CHIPS);
    await typeInto(w, "acme");
    await w.find('[data-testid="remote-dir-chip"]').trigger("click");
    expect((w.find('[data-testid="cell-dir-input"]').element as HTMLInputElement).value).toBe("/home/u/clients/acme/api");
    w.unmount();
  });

  // The launch panel closes on a window-level Escape: a non-empty box takes the key for itself.
  it("empties a non-empty box on Escape without letting the key reach the window", async () => {
    const reachedWindow = vi.fn();
    window.addEventListener("keydown", reachedWindow);
    const w = await mountForm(PRESET_FILTER_MIN_CHIPS);
    try {
      await typeInto(w, "acme");
      await filterBox(w).trigger("keydown", { key: "Escape", isComposing: true });
      expect((filterBox(w).element as HTMLInputElement).value).toBe("acme");
      expect(reachedWindow).toHaveBeenCalledTimes(1);

      await filterBox(w).trigger("keydown", { key: "Escape" });
      expect((filterBox(w).element as HTMLInputElement).value).toBe("");
      expect(chipPaths(w)).toHaveLength(PRESET_FILTER_MIN_CHIPS);
      expect(reachedWindow).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", reachedWindow);
      w.unmount();
    }
  });

  // The form is a <form> with a prefilled directory, so an Enter left alone would start a cell.
  it("holds Enter back from the form, except one that confirms an IME conversion", async () => {
    const w = await mountForm(PRESET_FILTER_MIN_CHIPS);
    const press = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init });
      filterBox(w).element.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press({})).toBe(true);
    expect(press({ isComposing: true })).toBe(false);
    expect(w.emitted("start")).toBeUndefined();
    w.unmount();
  });

  it("keeps the box out from under the close button", async () => {
    const w = await mountForm(PRESET_FILTER_MIN_CHIPS);
    expect(w.get('[data-testid="remote-chip-filter-row"]').classes()).toContain("pr-8");
    w.unmount();
  });
});

describe("the remote launch form's row order", () => {
  // The local form's order: filter, chips, agents, directory, start.
  it("lays its rows out as the local form does", async () => {
    const w = await mountForm(PRESET_FILTER_MIN_CHIPS);
    const rows = [...w.get('[data-testid="remote-launch"]').element.children];
    const indexOf = (selector: string) => rows.findIndex((row) => row.matches(selector) || row.querySelector(selector) !== null);
    const order = [
      '[data-testid="remote-chip-filter-row"]',
      '[data-testid="remote-dir-chip"]',
      '[data-testid="remote-agent-claude"]',
      '[data-testid="cell-dir-input"]',
      '[data-testid="remote-start"]',
    ].map(indexOf);
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    w.unmount();
  });
});
