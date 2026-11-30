// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { isInstalledTool, servedToolGroup, setInstalledToolNames } from "../../../../server/infra/tools/servedToolGroup";

describe("servedToolGroup", () => {
  afterEach(() => setInstalledToolNames([]));

  it("answers the shipped group for a shipped tool", () => {
    expect(servedToolGroup("presentChart")).toBe("render");
    expect(servedToolGroup("google")).toBe("external");
  });

  it("answers plugins for an installed tool, and only once it is installed", () => {
    expect(servedToolGroup("fetchWeather")).toBeNull();
    expect(isInstalledTool("fetchWeather")).toBe(false);
    setInstalledToolNames(["fetchWeather"]);
    expect(servedToolGroup("fetchWeather")).toBe("plugins");
    expect(isInstalledTool("fetchWeather")).toBe(true);
  });

  it("keeps a shipped tool in its own group even if an installed plugin names it", () => {
    setInstalledToolNames(["presentChart"]);
    expect(servedToolGroup("presentChart")).toBe("render");
  });

  it("leaves a tool that is neither shipped nor installed in no group", () => {
    setInstalledToolNames(["fetchWeather"]);
    for (const name of ["spawnBackgroundChat", "constructor", "__proto__", ""]) expect(servedToolGroup(name), name).toBeNull();
  });

  it("replaces the installed set rather than adding to it", () => {
    setInstalledToolNames(["a"]);
    setInstalledToolNames(["b"]);
    expect(servedToolGroup("a")).toBeNull();
    expect(servedToolGroup("b")).toBe("plugins");
  });
});
