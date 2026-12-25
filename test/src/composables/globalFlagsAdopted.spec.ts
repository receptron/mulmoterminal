import { describe, it, expect, vi } from "vitest";
import { useAppConfig } from "../../../src/composables/useAppConfig";
import { missingDirMode } from "../../../src/composables/missingDirMode";
import type { GlobalFlag } from "../../../src/composables/globalFlag";
// Imported for what it pulls in: every switch Settings shows makes its flag on import.
import "../../../src/components/SettingsModal.vue";

const { flags } = vi.hoisted(() => ({ flags: new Map<string, GlobalFlag>() }));

vi.mock("../../../src/composables/globalFlag", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../../src/composables/globalFlag")>();
  return {
    ...original,
    createGlobalFlag: (field: string, defaultOn: boolean) => {
      const flag = original.createGlobalFlag(field, defaultOn);
      flags.set(field, flag);
      return flag;
    },
  };
});

const valuesNow = () => Object.fromEntries([...flags].map(([field, flag]) => [field, flag.read()]));

describe("the switches Settings shows", () => {
  // One nobody adopts still saves and still works on the server; only its checkbox is wrong.
  it("each take the value the config has", async () => {
    const saved = Object.fromEntries(Object.entries(valuesNow()).map(([field, value]) => [field, !value]));
    expect(saved).toMatchObject({ autoDirIcon: false, copyOnSelect: true });
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ cwdPresets: [], ...saved })));
    await useAppConfig().loadConfig();
    expect(valuesNow()).toEqual(saved);
  });
});

it("the answer for a missing folder takes the value the config has (#4354)", async () => {
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ cwdPresets: [], missingDir: "create-git" })));
  await useAppConfig().loadConfig();
  expect(missingDirMode.value).toBe("create-git");
});
