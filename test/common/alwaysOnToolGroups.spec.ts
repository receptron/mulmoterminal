import { describe, it, expect } from "vitest";
import { ALWAYS_ON_TOOL_GROUPS, alwaysOnToolGroups, groupsHandedAtSpawn, pickAlwaysOnToolGroups } from "../../common/alwaysOnToolGroups";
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

describe("groupsHandedAtSpawn", () => {
  it("hands claude on the default login render only when the directory did not register it", () => {
    expect(groupsHandedAtSpawn({ agent: "claude", registered: [], readsRegistrationItself: true })).toEqual(["render"]);
    expect(groupsHandedAtSpawn({ agent: "claude", registered: ["render", "data"], readsRegistrationItself: true })).toEqual([]);
    expect(groupsHandedAtSpawn({ agent: "claude", registered: ["data"], readsRegistrationItself: true })).toEqual(["render"]);
  });

  it("hands an agent that does not read the registration the union, in TOOL_GROUPS order", () => {
    expect(groupsHandedAtSpawn({ agent: "codex", registered: [], readsRegistrationItself: false })).toEqual(["render"]);
    expect(groupsHandedAtSpawn({ agent: "codex", registered: ["external", "data"], readsRegistrationItself: false })).toEqual(["render", "data", "external"]);
    expect(groupsHandedAtSpawn({ agent: "claude", registered: ["plugins"], readsRegistrationItself: false })).toEqual(["render", "plugins"]);
  });

  it("never hands an agent without always-on groups more than it registered", () => {
    subsets.forEach((registered) => {
      expect(groupsHandedAtSpawn({ agent: "copilot", registered, readsRegistrationItself: false })).toEqual(TOOL_GROUPS.filter((g) => registered.includes(g)));
      expect(groupsHandedAtSpawn({ agent: "copilot", registered, readsRegistrationItself: true })).toEqual([]);
    });
  });

  it("over every registration: the cell ends up with render, and no server id twice", () => {
    subsets.forEach((registered) => {
      const handed = groupsHandedAtSpawn({ agent: "claude", registered, readsRegistrationItself: true });
      const reached = [...registered, ...handed];
      expect(reached).toContain("render");
      expect(new Set(reached).size, registered.join(",")).toBe(reached.length);
      const union = groupsHandedAtSpawn({ agent: "codex", registered, readsRegistrationItself: false });
      expect(union).toContain("render");
      registered.forEach((group) => expect(union).toContain(group));
    });
  });
});
