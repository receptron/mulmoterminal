import { describe, it, expect } from "vitest";
import { defineComponent } from "vue";
import { listedRuntimePlugins, runtimePluginView } from "../../../src/utils/runtimePluginModule";

const listing = {
  name: "@gui-chat-plugin/weather",
  version: "2.1.0",
  toolName: "fetchWeather",
  description: "d",
  assetBase: "/api/plugins/runtime/%40gui-chat-plugin%2Fweather/2.1.0",
};

describe("listedRuntimePlugins", () => {
  it("keeps every well-formed entry", () => {
    expect(listedRuntimePlugins({ plugins: [listing] })).toEqual([listing]);
  });

  it("keeps the content key, and drops an entry whose key is not a string", () => {
    const keyed = { ...listing, contentKey: "a".repeat(64) };
    expect(listedRuntimePlugins({ plugins: [keyed, { ...listing, contentKey: 7 }] })).toEqual([keyed]);
  });

  it("drops a malformed entry and keeps the rest", () => {
    const body = { plugins: [listing, { ...listing, toolName: 3 }, null, "x", { ...listing, version: undefined }] };
    expect(listedRuntimePlugins(body)).toEqual([listing]);
  });

  it("refuses an asset base outside the runtime plugin route", () => {
    for (const assetBase of ["https://elsewhere.example/x", "/api/plugin/fetchWeather", "//evil", ""]) {
      expect(listedRuntimePlugins({ plugins: [{ ...listing, assetBase }] }), assetBase).toEqual([]);
    }
  });

  it("reads a body without a list as no plugins", () => {
    for (const body of [null, undefined, {}, [], "plugins", { plugins: "x" }, { plugins: { 0: listing } }]) {
      expect(listedRuntimePlugins(body), JSON.stringify(body)).toEqual([]);
    }
  });
});

describe("runtimePluginView", () => {
  const View = defineComponent({ name: "WeatherView", render: () => null });

  it("finds the View as a named plugin export or under the default export", () => {
    expect(runtimePluginView({ plugin: { viewComponent: View } })).toBe(View);
    expect(runtimePluginView({ default: { plugin: { viewComponent: View } } })).toBe(View);
  });

  it("prefers the named export when both are present", () => {
    const Other = defineComponent({ name: "OtherWeatherView", render: () => null });
    expect(runtimePluginView({ plugin: { viewComponent: View }, default: { plugin: { viewComponent: Other } } })).toBe(View);
  });

  it("accepts a functional component", () => {
    const Functional = () => null;
    expect(runtimePluginView({ plugin: { viewComponent: Functional } })).toBe(Functional);
  });

  it("answers null for a module that ships no View", () => {
    for (const mod of [
      null,
      undefined,
      "x",
      {},
      { plugin: {} },
      { plugin: { viewComponent: "View" } },
      { plugin: { viewComponent: null } },
      { default: "x" },
    ]) {
      expect(runtimePluginView(mod), JSON.stringify(mod)).toBeNull();
    }
  });
});
