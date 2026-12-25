// #4253. A control the server refuses to save goes back to the setting in force. Every checkbox and
// select of these sections is walked, so one added later without that fails here.
import { describe, it, expect, vi, beforeEach, type MockInstance } from "vitest";
import { mount, flushPromises, type DOMWrapper } from "@vue/test-utils";
import type { Component } from "vue";
import { noteConfigAdopted } from "../../../../src/composables/configAdopted";
import TerminalKeysSection from "../../../../src/components/settings/TerminalKeysSection.vue";
import GitHubSection from "../../../../src/components/settings/GitHubSection.vue";
import SessionSection from "../../../../src/components/settings/SessionSection.vue";
import AppSettingsModal from "../../../../src/components/AppSettingsModal.vue";
import { useAppConfig } from "../../../../src/composables/useAppConfig";
import { NOTIFY_KINDS } from "../../../../common/notifyKinds";
import { postConfigField } from "../../../../src/composables/postConfigField";

noteConfigAdopted();

const server = vi.hoisted(() => ({ ok: false, hold: [] as Promise<void>[] }));
// Answers a macrotask later, as a real request does: the control has been redrawn by then.
vi.mock("../../../../src/composables/postConfigField", () => ({
  postConfigField: vi.fn(async (_field: string, value: unknown) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await server.hold.shift();
    return server.ok ? { ok: true, value } : { ok: false };
  }),
}));
const saves: MockInstance = vi.mocked(postConfigField);

const settled = async () => {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await flushPromises();
};

beforeEach(async () => {
  // On, since the push kinds are disabled while it is off.
  server.ok = true;
  await useAppConfig().savePushEnabled(true);
  server.ok = false;
  saves.mockClear();
});

const boxes = (w: ReturnType<typeof mount>): DOMWrapper<HTMLInputElement>[] => w.findAll<HTMLInputElement>("input[type=checkbox]");
const selects = (w: ReturnType<typeof mount>): DOMWrapper<HTMLSelectElement>[] => w.findAll<HTMLSelectElement>("select");
const otherOption = (select: HTMLSelectElement): string => [...select.options].find((option) => option.value !== select.value)?.value ?? "";

async function flipEach(controls: DOMWrapper<HTMLInputElement>[], expectChecked: (before: boolean) => boolean) {
  for (const box of controls) {
    const before = box.element.checked;
    saves.mockClear();
    await box.setValue(!before);
    await settled();
    const name = box.attributes("aria-label");
    expect(saves, name).toHaveBeenCalledTimes(1);
    expect(box.element.checked, name).toBe(expectChecked(before));
  }
}

const SECTIONS: [string, Component, number, number][] = [
  ["TerminalKeysSection", TerminalKeysSection, 4, 2],
  ["GitHubSection", GitHubSection, 2, 0],
  ["SessionSection", SessionSection, 7, 1],
];

describe.each(SECTIONS)("%s, when the save is refused", (_name, section, boxCount, selectCount) => {
  it("puts every box back", async () => {
    const w = mount(section);
    expect(boxes(w)).toHaveLength(boxCount);
    await flipEach(boxes(w), (before) => before);
  });

  it("puts every choice back", async () => {
    const w = mount(section);
    expect(selects(w)).toHaveLength(selectCount);
    for (const select of selects(w)) {
      const before = select.element.value;
      await select.setValue(otherOption(select.element));
      await settled();
      expect(select.element.value, select.attributes("aria-label")).toBe(before);
    }
    expect(saves).toHaveBeenCalledTimes(selectCount);
  });

  it("keeps every choice once the save is taken", async () => {
    server.ok = true;
    const w = mount(section);
    for (const select of selects(w)) {
      const picked = otherOption(select.element);
      await select.setValue(picked);
      await settled();
      expect(select.element.value, select.attributes("aria-label")).toBe(picked);
      expect(saves.mock.lastCall?.[1]).toBe(picked);
    }
  });

  it("keeps every box where it was put once the save is taken", async () => {
    server.ok = true;
    const w = mount(section);
    await flipEach(boxes(w), (before) => !before);
    await flipEach(boxes(w), (before) => !before);
  });
});

// These two save through the modal's events, so they are driven with the real wiring around them.
describe.each(["push", "sounds"])("the %s pane, when the save is refused", (tab) => {
  const openPane = async () => {
    const w = mount(AppSettingsModal, { attachTo: document.body });
    await w.get(`[data-testid="settings-tab-${tab}"]`).trigger("click");
    await settled();
    return { w, inPane: () => w.findAll<HTMLInputElement>(`[data-testid="settings-pane-${tab}"] input[type=checkbox]`) };
  };

  it("puts every box back", async () => {
    const { w, inPane } = await openPane();
    expect(inPane().length).toBeGreaterThan(1);
    await flipEach(inPane(), (before) => before);
    w.unmount();
  });

  it("does not carry a refused box into the next save", async () => {
    const { w, inPane } = await openPane();
    const [first, second] = inPane().slice(-2);
    const [firstChecked, secondChecked] = [first.element.checked, second.element.checked];
    await first.setValue(!firstChecked);
    await settled();
    server.ok = true;
    await second.setValue(!secondChecked);
    await settled();
    expect(first.element.checked).toBe(firstChecked);
    expect(second.element.checked).toBe(!secondChecked);
    const { pushKinds, soundKinds } = useAppConfig();
    expect(saves.mock.lastCall?.[1]).toEqual(tab === "push" ? pushKinds.value : soundKinds.value);
    w.unmount();
  });

  it("builds on every edit so far when reopened while a save is under way", async () => {
    server.ok = true;
    let release = () => {};
    server.hold = [Promise.resolve(), new Promise<void>((resolve) => (release = resolve))];
    const { w, inPane } = await openPane();
    const before = inPane()
      .slice(-2)
      .map((box) => box.element.checked);
    await inPane().at(-2)?.setValue(!before[0]);
    await inPane().at(-1)?.setValue(!before[1]);
    await settled();
    w.unmount();

    const reopened = await openPane();
    const { pushKinds, soundKinds } = useAppConfig();
    const stored = tab === "push" ? pushKinds : soundKinds;
    expect(stored.value).toEqual(saves.mock.calls[0]?.[1]);
    const shown = () =>
      reopened
        .inPane()
        .slice(-2)
        .map((box) => box.element.checked);
    expect(shown()).toEqual(before.map((checked) => !checked));
    await reopened.inPane().at(-1)?.setValue(before[1]);
    release();
    await settled();
    expect(shown()).toEqual([!before[0], before[1]]);
    expect(stored.value).toEqual(saves.mock.lastCall?.[1]);
    reopened.w.unmount();
  });

  it("keeps every box where it was put once the save is taken", async () => {
    server.ok = true;
    const { w, inPane } = await openPane();
    // The switch over the push kinds disables them, so it goes last on the way out and first back.
    await flipEach(inPane().reverse(), (before) => !before);
    await flipEach(inPane(), (before) => !before);
    w.unmount();
  });
});

describe("the sound of each moment", () => {
  const openChoices = async () => {
    server.ok = true;
    await useAppConfig().saveSoundKinds([...NOTIFY_KINDS]);
    await useAppConfig().saveSounds({});
    server.ok = false;
    const w = mount(AppSettingsModal, { attachTo: document.body });
    await w.get('[data-testid="settings-tab-sounds"]').trigger("click");
    const choices = w.findAll<HTMLSelectElement>('[data-testid="settings-pane-sounds"] select:not(:disabled)');
    expect(choices).toHaveLength(NOTIFY_KINDS.length);
    return { w, choices };
  };

  it("goes back when the save is refused, and is not sent with the next one", async () => {
    const { w, choices } = await openChoices();
    for (const choice of choices) {
      await choice.setValue(otherOption(choice.element));
      await settled();
      expect(choice.element.value, choice.attributes("aria-label")).toBe("");
      expect(Object.keys(saves.mock.lastCall?.[1])).toHaveLength(1);
    }
    w.unmount();
  });

  it("stays, and is stored, when the save is taken", async () => {
    const { w, choices } = await openChoices();
    server.ok = true;
    for (const choice of choices) {
      const picked = otherOption(choice.element);
      await choice.setValue(picked);
      await settled();
      expect(choice.element.value, choice.attributes("aria-label")).toBe(picked);
    }
    expect(Object.keys(useAppConfig().sounds.value).sort()).toEqual([...NOTIFY_KINDS].sort());
    w.unmount();
  });
});
