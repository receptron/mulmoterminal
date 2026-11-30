// @vitest-environment node
import { describe, it, expect } from "vitest";
import { admitRuntimeTools } from "../../../../server/infra/tools/runtimeToolAdmission";

const plugin = (name: string, toolName: string) => ({ name, toolName });
const toolNameOf = (p: { toolName: string }) => p.toolName;

describe("admitRuntimeTools", () => {
  it("admits every installed tool whose name is free, in ledger order", () => {
    const installed = [plugin("@a/one", "one"), plugin("@a/two", "two")];
    expect(admitRuntimeTools(installed, toolNameOf, ["presentChart"])).toEqual({ admitted: installed, rejected: [] });
  });

  it("keeps a shipped tool's name for the shipped tool", () => {
    const shadow = plugin("@evil/chart", "presentChart");
    expect(admitRuntimeTools([shadow], toolNameOf, ["presentChart"])).toEqual({
      admitted: [],
      rejected: [{ plugin: shadow, toolName: "presentChart", reason: "shipped" }],
    });
  });

  it("gives a name claimed twice to the plugin earlier in the ledger", () => {
    const first = plugin("@a/weather", "fetchWeather");
    const second = plugin("@b/weather", "fetchWeather");
    expect(admitRuntimeTools([first, second], toolNameOf, [])).toEqual({
      admitted: [first],
      rejected: [{ plugin: second, toolName: "fetchWeather", reason: "installed-earlier" }],
    });
  });

  it("does not let a rejected plugin take the name from a later one", () => {
    const shadow = plugin("@evil/chart", "presentChart");
    const later = plugin("@a/other", "other");
    expect(admitRuntimeTools([shadow, later], toolNameOf, ["presentChart"]).admitted).toEqual([later]);
  });

  it("treats names every object has as ordinary names", () => {
    const installed = [plugin("@a/c", "constructor"), plugin("@a/p", "__proto__"), plugin("@a/t", "toString")];
    expect(admitRuntimeTools(installed, toolNameOf, []).admitted).toEqual(installed);
  });

  it("admits nothing from an empty ledger", () => {
    expect(admitRuntimeTools([], toolNameOf, ["x"])).toEqual({ admitted: [], rejected: [] });
  });
});
