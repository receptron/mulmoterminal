import { afterEach, describe, it, expect } from "vitest";
import { nextTick } from "vue";
import { mount } from "@vue/test-utils";
import { burnerOf, burnerOfProgram, showsEnma, type Burner, type SessionEffort } from "../../../src/components/burner";
import { initialConnView, type ConnViewState } from "../../../src/composables/connViewFrames";
import { setPlayfulEffects } from "../../../src/composables/playfulEffects";
import BurnerMark from "../../../src/components/BurnerMark.vue";

const effort = (over: Partial<SessionEffort> = {}): SessionEffort => ({
  sessionId: null,
  status: "working",
  inBackground: false,
  activeAgents: 1,
  heatLevel: 0,
  ...over,
});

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

describe("burnerOfProgram", () => {
  const view = (over: Partial<ConnViewState> = {}): ConnViewState => ({ ...initialConnView(null), status: "connected", ...over });

  it.each([
    [0, null],
    [2, null],
    [3, { level: "burn", agents: 0, sessionId: "s" }],
    [4, { level: "burn", agents: 0, sessionId: "s" }],
  ] as const)("at heat %i", (heatLevel, expected) => {
    expect(burnerOfProgram(view({ heatLevel }), "s")).toEqual(expected);
  });

  it("is not lit by agents, by a program that ended, or by no connection at all", () => {
    expect(burnerOfProgram(view({ activeAgents: 30 }), "s")).toBeNull();
    expect(burnerOfProgram(view({ heatLevel: 4, sessionEnded: true }), "s")).toBeNull();
    expect(burnerOfProgram(undefined, "s")).toBeNull();
  });
});

describe("BurnerMark", () => {
  const mark = (burner: Burner) => mount(BurnerMark, { props: { burner } });

  it("says the level in words, with the number only for more than one agent", () => {
    const one = mark({ level: "cook", agents: 1, sessionId: null });
    expect(one.attributes("aria-label")).toBe("Cooking: the agent is working");
    expect(one.find('[data-testid="cockpit-agents"]').exists()).toBe(false);
    const many = mark({ level: "burn", agents: 30, sessionId: null });
    expect(many.attributes("aria-label")).toContain("30 agents");
    expect(many.get('[data-testid="cockpit-agents"]').text()).toBe("30");
  });

  it("moves the strong flame alone, and not under reduced motion", () => {
    expect(mark({ level: "simmer", agents: 0, sessionId: null }).html()).not.toContain("animate-burner-flame");
    expect(mark({ level: "cook", agents: 1, sessionId: null }).html()).not.toContain("animate-burner-flame");
    const strong = mark({ level: "burn", agents: 5, sessionId: null }).html();
    expect(strong).toContain("animate-burner-flame");
    expect(strong).toContain("motion-reduce:animate-none");
  });

  it("holds the strong flame still for a session set aside", () => {
    const parked = mount(BurnerMark, { props: { burner: { level: "burn", agents: 5, sessionId: null }, still: true } });
    expect(parked.html()).not.toContain("animate-burner-flame");
    expect(parked.attributes("data-level")).toBe("burn");
  });

  it("says the words it is given instead of its own", () => {
    const named = mount(BurnerMark, { props: { burner: { level: "cook", agents: 1, sessionId: null }, label: "Missed" } });
    expect([named.attributes("aria-label"), named.attributes("data-tip")]).toEqual(["Missed", "Missed"]);
  });

  it("is the flame alone where the place around it does the talking", () => {
    const rail = mount(BurnerMark, { props: { burner: { level: "burn", agents: 30, sessionId: null }, decorative: true } });
    expect(rail.attributes("aria-hidden")).toBe("true");
    expect(rail.attributes()).not.toHaveProperty("aria-label");
    expect(rail.attributes()).not.toHaveProperty("data-tip");
    expect(rail.find('[data-testid="cockpit-agents"]').exists()).toBe(false);
  });
});

describe("Enma in the strong flame", () => {
  const SESSIONS = Array.from({ length: 300 }, (_, i) => `session-${i}`);
  const burning = (sessionId: string | null): Burner => ({ level: "burn", agents: 5, sessionId });
  const chosen = SESSIONS.find((id) => showsEnma(burning(id), "random")) ?? "";
  const mark = (burner: Burner, still = false) => mount(BurnerMark, { props: { burner, still } });
  const face = '[data-testid="burner-enma"]';
  afterEach(() => setPlayfulEffects("random"));

  it("is there for some sessions, not for all", () => {
    const share = SESSIONS.filter((id) => showsEnma(burning(id), "random")).length / SESSIONS.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.5);
  });

  it("is only in the strong flame, only for a session, and gone with the playful effects", () => {
    expect(showsEnma({ ...burning(chosen), level: "cook" }, "random")).toBe(false);
    expect(showsEnma({ ...burning(chosen), level: "simmer" }, "random")).toBe(false);
    expect(showsEnma(burning(null), "random")).toBe(false);
    expect(showsEnma(burning(chosen), "off")).toBe(false);
    expect(showsEnma(burning(chosen), "bomb")).toBe(true);
  });

  it("takes the middle flame's place and leaves the words, the number and the moving flames", () => {
    const w = mark(burning(chosen));
    expect(w.find(face).exists()).toBe(true);
    expect(w.findAll(".animate-burner-flame")).toHaveLength(2);
    expect(w.attributes("aria-label")).toContain("Burning");
    expect(w.get('[data-testid="cockpit-agents"]').text()).toBe("5");
    expect(mark(burning(chosen), true).html()).not.toContain("animate-burner-flame");
  });

  it("goes back to the plain flame the moment the playful effects are turned off", async () => {
    const w = mark(burning(chosen));
    setPlayfulEffects("off");
    await nextTick();
    expect(w.find(face).exists()).toBe(false);
    expect(w.findAll(".animate-burner-flame")).toHaveLength(3);
  });
});
