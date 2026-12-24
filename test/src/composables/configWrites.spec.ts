// Every way this page changes a setting has to be counted, or a config read under way at that moment
// brings the old value back.
import { afterEach, expect, it, vi } from "vitest";
import { configWritesTaken } from "../../../src/composables/configWrites";
import { postConfigField } from "../../../src/composables/postConfigField";
import { postEntryChange } from "../../../src/composables/configEntryChange";
import { setKeymapBinding } from "../../../src/composables/keymapEditing";
import { applyKeymapPreset } from "../../../src/components/settings/keymapPresetApi";
import { useAppConfig } from "../../../src/composables/useAppConfig";

const isProblem = (value: unknown): value is "full" => value === "full";
const WRITES = [
  { name: "one field", write: () => postConfigField("copyOnSelect", false) },
  { name: "one entry of a list", write: () => postEntryChange("/api/config/accounts/add", {}, isProblem) },
  { name: "one shortcut", write: () => setKeymapBinding("zoom-next", null) },
  { name: "the recommended shortcuts", write: () => applyKeymapPreset("mac", []) },
  { name: "a palette favorite", write: () => useAppConfig().setPaletteFavorite("k", true) },
];
const answer = (status: number) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ copyOnSelect: false, keymap: {}, paletteFavorites: [] }), { status })),
  );
afterEach(() => vi.unstubAllGlobals());

it.each(WRITES)("counts $name the server took, and not one it refused", async ({ write }) => {
  const before = configWritesTaken();
  answer(503);
  await write();
  expect(configWritesTaken()).toBe(before);
  answer(200);
  await write();
  expect(configWritesTaken()).toBe(before + 1);
});
