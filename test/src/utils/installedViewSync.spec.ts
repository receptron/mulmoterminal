import { describe, it, expect } from "vitest";
import { planViewSync, viewAssetBase, viewKey } from "../../../src/utils/installedViewSync";
import type { ListedRuntimePlugin } from "../../../src/utils/runtimePluginModule";

const weather: ListedRuntimePlugin = {
  name: "@gui-chat-plugin/weather",
  version: "2.1.0",
  toolName: "fetchWeather",
  assetBase: "/api/plugins/runtime/%40gui-chat-plugin%2Fweather/2.1.0",
  contentKey: "a".repeat(64),
};
const keyless: ListedRuntimePlugin = { name: weather.name, version: weather.version, toolName: weather.toolName, assetBase: weather.assetBase };
const counter: ListedRuntimePlugin = { ...weather, name: "counter", version: "0.1.0", toolName: "count", assetBase: "/api/plugins/runtime/counter/0.1.0" };

const loadedFrom = (...plugins: ListedRuntimePlugin[]) => new Map(plugins.map((plugin) => [plugin.toolName, viewKey(plugin)]));

describe("planViewSync", () => {
  it("loads everything on the first read", () => {
    expect(planViewSync(new Map(), [weather, counter])).toEqual({ load: [weather, counter], drop: [] });
  });

  it("does nothing when the list is what was loaded", () => {
    expect(planViewSync(loadedFrom(weather, counter), [weather, counter])).toEqual({ load: [], drop: [] });
  });

  it("loads a newly installed plugin and leaves the rest", () => {
    expect(planViewSync(loadedFrom(weather), [weather, counter])).toEqual({ load: [counter], drop: [] });
  });

  it("drops a removed plugin", () => {
    expect(planViewSync(loadedFrom(weather, counter), [weather])).toEqual({ load: [], drop: ["count"] });
    expect(planViewSync(loadedFrom(weather), [])).toEqual({ load: [], drop: ["fetchWeather"] });
  });

  it("reloads a reinstall: same name and version, different bytes", () => {
    const rebuilt = { ...weather, contentKey: "b".repeat(64) };
    expect(planViewSync(loadedFrom(weather), [rebuilt])).toEqual({ load: [rebuilt], drop: [] });
  });

  it("reloads a version change, and a different package taking the tool name", () => {
    const upgraded = { ...weather, version: "2.2.0" };
    const other = { ...weather, name: "@someone/weather" };
    expect(planViewSync(loadedFrom(weather), [upgraded]).load).toEqual([upgraded]);
    expect(planViewSync(loadedFrom(weather), [other]).load).toEqual([other]);
  });

  it("reloads once a key appears where a server without one listed none", () => {
    expect(planViewSync(loadedFrom(keyless), [weather]).load).toEqual([weather]);
    expect(planViewSync(loadedFrom(keyless), [keyless]).load).toEqual([]);
  });
});

describe("viewAssetBase", () => {
  it("puts the content key in the path, so the View and every chunk it imports are new URLs after a reinstall", () => {
    expect(viewAssetBase(weather)).toBe(`${weather.assetBase}/@${"a".repeat(64)}`);
    expect(viewAssetBase({ ...weather, contentKey: "b".repeat(64) })).not.toBe(viewAssetBase(weather));
  });

  it("encodes the key and keeps the plain base when there is none", () => {
    expect(viewAssetBase({ ...weather, contentKey: "a/b" })).toBe(`${weather.assetBase}/@a%2Fb`);
    expect(viewAssetBase(keyless)).toBe(weather.assetBase);
  });
});
