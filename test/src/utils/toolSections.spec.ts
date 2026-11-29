import { describe, it, expect } from "vitest";
import { TOOL_GROUPS, toolsInGroup } from "../../../common/toolGroups";
import { availableToolsFrom, toolSections } from "../../../src/utils/toolSections";

const shippedTools = TOOL_GROUPS.flatMap((group) => toolsInGroup(group));

describe("availableToolsFrom", () => {
  it("takes the server's group, and the shipped table's when the server sends none", () => {
    expect(availableToolsFrom([{ toolName: "fetchWeather", group: "plugins" }, { toolName: "presentChart" }])).toEqual([
      { name: "fetchWeather", group: "plugins" },
      { name: "presentChart", group: "render" },
    ]);
  });

  it("reads a group the server says is none, or one it does not know, as none", () => {
    expect(
      availableToolsFrom([
        { toolName: "spawnBackgroundChat", group: null },
        { toolName: "x", group: "future-group" },
      ]),
    ).toEqual([
      { name: "spawnBackgroundChat", group: null },
      { name: "x", group: null },
    ]);
  });

  it("drops an entry without a name", () => {
    expect(availableToolsFrom([null, "presentChart", { title: "t" }, { toolName: 3 }])).toEqual([]);
  });
});

describe("toolSections", () => {
  it("lists an installed tool under plugins, after nothing it does not belong with", () => {
    const sections = toolSections(
      availableToolsFrom([
        { toolName: "fetchWeather", group: "plugins" },
        { toolName: "presentChart", group: "render" },
      ]),
    );
    expect(sections).toEqual([
      { group: "render", names: ["presentChart"] },
      { group: "plugins", names: ["fetchWeather"] },
    ]);
  });

  it("keeps the shipped table's order for shipped tools, and the server's for the rest", () => {
    const sections = toolSections([
      { name: "zInstalled", group: "plugins" },
      { name: "presentHtml", group: "render" },
      { name: "aInstalled", group: "plugins" },
      { name: "presentChart", group: "render" },
    ]);
    const render = toolsInGroup("render").filter((name) => name === "presentChart" || name === "presentHtml");
    expect(sections).toEqual([
      { group: "render", names: render },
      { group: "plugins", names: ["zInstalled", "aInstalled"] },
    ]);
  });

  it("shows every group's shipped tools before the server has answered", () => {
    expect(toolSections(null)).toEqual(TOOL_GROUPS.map((group) => ({ group, names: toolsInGroup(group) })).filter((section) => section.names.length > 0));
  });

  it("shows nothing for a session the server says has nothing", () => {
    expect(toolSections([])).toEqual([]);
  });

  // The answer of a server older than the `group` field: any subset of the shipped tools, in any
  // order. Each section must hold exactly its shipped members that were offered, in the table's order.
  it("groups an answer without groups exactly as the shipped table does", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x80000000;
    };
    for (let index = 0; index < 500; index++) {
      const offered = [...shippedTools, "spawnBackgroundChat"].filter(() => random() < 0.5).sort(() => random() - 0.5);
      const expected = TOOL_GROUPS.map((group) => ({ group, names: toolsInGroup(group).filter((name) => offered.includes(name)) })).filter(
        (section) => section.names.length > 0,
      );
      expect(toolSections(availableToolsFrom(offered.map((toolName) => ({ toolName, title: toolName }))))).toEqual(expected);
    }
  });
});
