import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { burnerOf, type Burner, type SessionEffort } from "../../../src/components/burner";
import BurnerMark from "../../../src/components/BurnerMark.vue";

const effort = (over: Partial<SessionEffort> = {}): SessionEffort => ({ status: "working", inBackground: false, activeAgents: 1, heatLevel: 0, ...over });

describe("burnerOf", () => {
  it.each(["idle", "blocked", "done"] as const)("shows no burner on a row that is %s, however hot", (status) => {
    expect(burnerOf(effort({ status, activeAgents: 30, heatLevel: 4 }))).toBeNull();
  });

  it.each([
    ["the agent alone", {}, "cook"],
    ["no agent heard of yet", { activeAgents: 0 }, "cook"],
    ["just under the agent limit", { activeAgents: 4 }, "cook"],
    ["at the agent limit", { activeAgents: 5 }, "burn"],
    ["warm CPU", { heatLevel: 2 }, "cook"],
    ["hot CPU", { heatLevel: 3 }, "burn"],
    ["background work alone", { inBackground: true, activeAgents: 0 }, "simmer"],
    ["many background agents", { inBackground: true, activeAgents: 5 }, "burn"],
    ["a background build on hot CPU", { inBackground: true, activeAgents: 0, heatLevel: 4 }, "burn"],
  ] as const)("%s", (_name, over, level) => {
    expect(burnerOf(effort(over))?.level).toBe(level);
  });
});

describe("BurnerMark", () => {
  const mark = (burner: Burner) => mount(BurnerMark, { props: { burner } });

  it("says the level in words, with the number only for more than one agent", () => {
    const one = mark({ level: "cook", agents: 1 });
    expect(one.attributes("aria-label")).toBe("Cooking: the agent is working");
    expect(one.find('[data-testid="cockpit-agents"]').exists()).toBe(false);
    const many = mark({ level: "burn", agents: 30 });
    expect(many.attributes("aria-label")).toContain("30 agents");
    expect(many.get('[data-testid="cockpit-agents"]').text()).toBe("30");
  });

  it("moves the strong flame alone, and not under reduced motion", () => {
    expect(mark({ level: "simmer", agents: 0 }).html()).not.toContain("animate-burner-flame");
    expect(mark({ level: "cook", agents: 1 }).html()).not.toContain("animate-burner-flame");
    const strong = mark({ level: "burn", agents: 5 }).html();
    expect(strong).toContain("animate-burner-flame");
    expect(strong).toContain("motion-reduce:animate-none");
  });
});
