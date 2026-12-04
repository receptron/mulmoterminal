import { describe, it, expect } from "vitest";
import {
  ALWAYS_ON_TOOL_GROUPS,
  ALWAYS_ON_WITHHELD_TOOLS,
  alwaysOnToolGroups,
  groupsHandedAtSpawn,
  pickAlwaysOnToolGroups,
  withheldToolsFor,
} from "../../common/alwaysOnToolGroups";
import { groupOfTool } from "../../common/toolGroups";
import { SESSION_AGENTS } from "../../common/sessionAgent";
import { TOOL_GROUPS, type ToolGroup } from "../../common/toolGroups";
import type { CustomAgent } from "../../common/customAgents";

const ollama: CustomAgent = { id: "ollama", label: "Ollama", command: "ollama launch claude --", agent: "claude" };

describe("alwaysOnToolGroups", () => {
  it("gives claude and codex render, and no other group", () => {
    expect(ALWAYS_ON_TOOL_GROUPS).toEqual(["render"]);
    expect(alwaysOnToolGroups("claude")).toEqual(["render"]);
    expect(alwaysOnToolGroups("codex")).toEqual(["render"]);
  });

  it("gives every other agent nothing, so their switch stays the only route", () => {
    SESSION_AGENTS.filter((agent) => agent !== "claude" && agent !== "codex").forEach((agent) => {
      expect(alwaysOnToolGroups(agent), agent).toEqual([]);
    });
  });
});

describe("pickAlwaysOnToolGroups", () => {
  it("answers for a built-in pick", () => {
    expect(pickAlwaysOnToolGroups("claude", [])).toEqual(["render"]);
    expect(pickAlwaysOnToolGroups("copilot", [])).toEqual([]);
    expect(pickAlwaysOnToolGroups("shell", [])).toEqual([]);
  });

  it("answers for a custom agent as the CLI it declares", () => {
    expect(pickAlwaysOnToolGroups("custom:ollama", [ollama])).toEqual(["render"]);
  });

  it("answers nothing for a custom pick that is not configured, or a value that is no agent", () => {
    expect(pickAlwaysOnToolGroups("custom:gone", [ollama])).toEqual([]);
    expect(pickAlwaysOnToolGroups("custom:gone", [])).toEqual([]);
  });
});

// Every subset of the groups, so both branches are checked against every registration a directory can have.
const subsets: ToolGroup[][] = TOOL_GROUPS.reduce<ToolGroup[][]>((acc, group) => [...acc, ...acc.map((subset) => [...subset, group])], [[]]);

const handed = (agent: "claude" | "codex" | "copilot", registered: readonly ToolGroup[], readsRegistrationItself: boolean) =>
  groupsHandedAtSpawn({ agent, registered, readsRegistrationItself });

const expectAlwaysOnOnlyWithin = ({ groups, alwaysOnOnly }: { groups: ToolGroup[]; alwaysOnOnly: ToolGroup[] }, registered: readonly ToolGroup[]) => {
  expect(alwaysOnOnly.every((group) => groups.includes(group))).toBe(true);
  expect(alwaysOnOnly.some((group) => registered.includes(group))).toBe(false);
};

describe("groupsHandedAtSpawn", () => {
  it("hands claude on the default login render only when the directory did not register it", () => {
    expect(handed("claude", [], true)).toEqual({ groups: ["render"], alwaysOnOnly: ["render"] });
    expect(handed("claude", ["render", "data"], true)).toEqual({ groups: [], alwaysOnOnly: [] });
    expect(handed("claude", ["data"], true)).toEqual({ groups: ["render"], alwaysOnOnly: ["render"] });
  });

  it("hands an agent that does not read the registration the union, in TOOL_GROUPS order", () => {
    expect(handed("codex", [], false)).toEqual({ groups: ["render"], alwaysOnOnly: ["render"] });
    expect(handed("codex", ["external", "data"], false)).toEqual({ groups: ["render", "data", "external"], alwaysOnOnly: ["render"] });
    expect(handed("claude", ["plugins"], false)).toEqual({ groups: ["render", "plugins"], alwaysOnOnly: ["render"] });
  });

  // A registered render is the folder's own choice, so it is served whole: not always-on only.
  it("does not mark render always-on only when the directory registered it", () => {
    expect(handed("codex", ["render"], false)).toEqual({ groups: ["render"], alwaysOnOnly: [] });
  });

  it("never hands an agent without always-on groups more than it registered", () => {
    subsets.forEach((registered) => {
      expect(handed("copilot", registered, false)).toEqual({ groups: TOOL_GROUPS.filter((g) => registered.includes(g)), alwaysOnOnly: [] });
      expect(handed("copilot", registered, true)).toEqual({ groups: [], alwaysOnOnly: [] });
    });
  });

  it("over every registration: render is reached, no server id twice, and always-on only means unregistered", () => {
    subsets.forEach((registered) => {
      const own = handed("claude", registered, true);
      const reached = [...registered, ...own.groups];
      expect(reached).toContain("render");
      expect(new Set(reached).size, registered.join(",")).toBe(reached.length);
      const union = handed("codex", registered, false);
      expect(union.groups).toContain("render");
      registered.forEach((group) => expect(union.groups).toContain(group));
      [own, union].forEach((result) => expectAlwaysOnOnlyWithin(result, registered));
    });
  });
});

describe("the tools an always-on group withholds", () => {
  it("withholds presentBrep, which runs the agent's JavaScript unsandboxed in the server", () => {
    expect(ALWAYS_ON_WITHHELD_TOOLS).toEqual(["presentBrep"]);
    expect(withheldToolsFor(true)).toEqual(["presentBrep"]);
    expect(withheldToolsFor(false)).toEqual([]);
  });

  it("names only tools that belong to an always-on group, so the withholding is not dead text", () => {
    ALWAYS_ON_WITHHELD_TOOLS.forEach((tool) => expect(ALWAYS_ON_TOOL_GROUPS).toContain(groupOfTool(tool)));
  });
});
