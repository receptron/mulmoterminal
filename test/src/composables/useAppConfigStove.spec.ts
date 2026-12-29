import { afterEach, expect, it, vi } from "vitest";
import { cockpitStove, setCockpitStove } from "../../../src/composables/cockpitStove";
import { useAppConfig } from "../../../src/composables/useAppConfig";

afterEach(() => {
  vi.unstubAllGlobals();
  setCockpitStove(true);
});

it.each([
  [{}, true],
  [{ cockpitStove: true }, true],
  [{ cockpitStove: false }, false],
])("shows the stove above the roster as the loaded config %o says (#4387)", async (config, shown) => {
  setCockpitStove(!shown);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(config))),
  );
  await useAppConfig().loadConfig();
  expect(cockpitStove.value).toBe(shown);
});
