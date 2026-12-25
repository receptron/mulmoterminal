// The Overview screen (#4225): what waits, answered in place, and a line per project.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { Overview, OverviewWaiting } from "../../../../common/overview";
import { gridSessionJump } from "../../../../src/composables/gridSessionJump";
import { router } from "../../../../src/router";
import { refreshOverview } from "../../../../src/composables/overviewStore";

const OverviewPane = (await import("../../../../src/components/overview/OverviewPane.vue")).default;

const asking = (session: string): OverviewWaiting => ({
  session,
  project: "me/app",
  title: "Add a button",
  question: {
    sessionId: session,
    toolUseId: `tool-${session}`,
    questions: [{ question: "Which side?", header: "", options: [{ label: "Left" }, { label: "Right" }], multiSelect: false }],
  },
  answerable: true,
  asked: null,
});

// `issues` is absent from a server before the issue queue.
type Served = Omit<Overview, "issues"> & Partial<Overview>;
let served: Served | null;
let answerStatus: number;
let answerReason: string;
let posts: { url: string; body: unknown }[];

beforeEach(() => {
  served = { waiting: [], projects: [] };
  answerStatus = 200;
  answerReason = "closed";
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/overview") return served ? new Response(JSON.stringify(served)) : new Response("{}", { status: 500 });
      posts.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ ok: answerStatus === 200, reason: answerReason }), { status: answerStatus });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  gridSessionJump.value = null;
  vi.unstubAllGlobals();
});

const shown = async () => {
  const wrapper = mount(OverviewPane);
  await flushPromises();
  return wrapper;
};

describe("OverviewPane", () => {
  it("says so when nothing is waiting", async () => {
    const wrapper = await shown();
    expect(wrapper.text()).toContain("Nothing needs you right now");
    expect(wrapper.find("[data-testid=overview-waiting]").exists()).toBe(false);
  });

  it("takes what the user wants done, below what waits for them", async () => {
    served = { waiting: [asking("a")], projects: [] };
    const html = (await shown()).html();
    expect(html.indexOf("request-box")).toBeGreaterThan(html.indexOf("overview-waiting"));
  });

  it("answers a question by its option, for the session that asked", async () => {
    served = { waiting: [asking("a"), asking("b")], projects: [] };
    const wrapper = await shown();
    const second = wrapper.findAll("[data-testid=overview-waiting]")[1];
    await second?.findAll("[data-testid=question-option]")[1]?.trigger("click");
    await flushPromises();
    expect(posts).toEqual([{ url: "/api/question/b/answer?surface=overview", body: { toolUseId: "tool-b", picks: [[1]] } }]);
    expect(wrapper.findAll("[data-testid=overview-sent]")).toHaveLength(1);
  });

  it("says a half-delivered answer has to be finished in the terminal, once the server offers it no more", async () => {
    served = { waiting: [asking("a")], projects: [] };
    answerStatus = 409;
    answerReason = "partial";
    const wrapper = await shown();
    served = { waiting: [{ ...asking("a"), answerable: false }], projects: [] };
    await wrapper.get("[data-testid=question-option]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=overview-sent]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=question-option]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=overview-refused]").text()).toContain("Finish it in the terminal");
  });

  it("leaves a question still open long after the answer to its terminal, as the server then says", async () => {
    served = { waiting: [asking("a")], projects: [] };
    const wrapper = await shown();
    vi.useFakeTimers();
    served = { waiting: [{ ...asking("a"), answerable: false }], projects: [] };
    await wrapper.get("[data-testid=question-option]").trigger("click");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(wrapper.find("[data-testid=overview-sent]").exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(wrapper.find("[data-testid=overview-sent]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=question-option]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=overview-waiting]").text()).toContain("answered in its terminal");
  });

  it("does not offer an answered question again from an old list, when no read since has succeeded", async () => {
    served = { waiting: [asking("a")], projects: [] };
    const wrapper = await shown();
    vi.useFakeTimers();
    served = null;
    await wrapper.get("[data-testid=question-option]").trigger("click");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(wrapper.find("[data-testid=overview-sent]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=question-option]").exists()).toBe(false);
  });

  it("names the terminal by what is known of it, and says when no cell shows it", async () => {
    served = { waiting: [asking("a"), { ...asking("b"), title: "" }], projects: [] };
    gridSessionJump.value = { has: (session) => session === "a", goTo: vi.fn(), goToSlot: vi.fn() };
    const cards = (await shown()).findAll("[data-testid=overview-waiting]");
    expect(cards.map((card) => card.text().includes("not in the grid yet"))).toEqual([false, true]);
    expect(cards[1]?.attributes("aria-label")).toBe("me/app, b");
    gridSessionJump.value = null;
    await flushPromises();
    expect(cards[0]?.text()).toContain("not in the grid yet");
  });

  it("does not call a refused answer answered", async () => {
    served = { waiting: [asking("a")], projects: [] };
    answerStatus = 409;
    const wrapper = await shown();
    await wrapper.get("[data-testid=question-option]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=overview-sent]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=question-failure]").exists()).toBe(true);
  });

  it("sends the user's own words to the session that asked", async () => {
    served = { waiting: [asking("a"), asking("b")], projects: [] };
    const wrapper = await shown();
    const second = wrapper.findAll("[data-testid=overview-waiting]")[1];
    await second?.get("[data-testid=question-other]").setValue("In the middle");
    await second?.get("[data-testid=question-other-btn]").trigger("click");
    await flushPromises();
    expect(posts).toEqual([{ url: "/api/question/b/answer?surface=overview", body: { toolUseId: "tool-b", text: "In the middle" } }]);
  });

  it("keeps the user's own words in sight when they did not arrive", async () => {
    served = { waiting: [asking("a")], projects: [] };
    answerStatus = 409;
    answerReason = "unwritable";
    const wrapper = await shown();
    await wrapper.get("[data-testid=question-other]").setValue("In the middle");
    await wrapper.get("[data-testid=question-other-btn]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=overview-unsent]").text()).toContain("In the middle");
    served = { waiting: [{ ...asking("a"), answerable: false }], projects: [] };
    await refreshOverview();
    await flushPromises();
    expect(wrapper.get("[data-testid=overview-unsent]").text()).toContain("In the middle");
  });

  it("keeps what the user was still writing when the question becomes one for the terminal, and after", async () => {
    served = { waiting: [asking("a")], projects: [] };
    const wrapper = await shown();
    await wrapper.get("[data-testid=question-other]").setValue("In the mid");
    served = { waiting: [{ ...asking("a"), answerable: false }], projects: [] };
    await refreshOverview();
    await flushPromises();
    expect(wrapper.get("[data-testid=overview-unsent]").text()).toContain("In the mid");
    served = { waiting: [asking("a")], projects: [] };
    await refreshOverview();
    await flushPromises();
    expect(wrapper.find("[data-testid=overview-unsent]").exists()).toBe(false);
    expect((wrapper.get("[data-testid=question-other]").element as HTMLTextAreaElement).value).toBe("In the mid");
  });

  it("shows the next question of a session afresh, whatever became of the last", async () => {
    served = { waiting: [asking("a")], projects: [] };
    const wrapper = await shown();
    const next = asking("a");
    served = { waiting: [{ ...next, question: next.question && { ...next.question, toolUseId: "tool-2" } }], projects: [] };
    await wrapper.get("[data-testid=question-option]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=overview-sent]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=question-option]").exists()).toBe(true);
  });

  it("offers only the terminal for a permission prompt, and for a session it cannot type into", async () => {
    gridSessionJump.value = { has: (session) => session === "a", goTo: vi.fn(), goToSlot: vi.fn() };
    served = {
      waiting: [
        { ...asking("a"), question: null },
        { ...asking("b"), answerable: false },
      ],
      projects: [],
    };
    const wrapper = await shown();
    expect(wrapper.find("[data-testid=question-option]").exists()).toBe(false);
    const [permission, survivor] = wrapper.findAll("[data-testid=overview-waiting]");
    expect(permission?.get("[data-testid=overview-open-terminal]").attributes("aria-label")).toContain("me/app");
    expect(survivor?.text()).toContain("Which side?");
    // The grid's link either way: it is what gives a session its cell, and what holds the view on it.
    for (const [card, session] of [
      [permission, "a"],
      [survivor, "b"],
    ] as const) {
      await router.push("/overview");
      await card?.get("[data-testid=overview-open-terminal]").trigger("click");
      await flushPromises();
      expect(router.currentRoute.value).toMatchObject({ name: "terminals", query: { session } });
    }
  });

  it("tells two sessions of one name apart, in the card and in its way to the terminal", async () => {
    served = { waiting: ["aaaaaaaa-1", "bbbbbbbb-1"].map((id) => ({ ...asking(id), question: null })), projects: [] };
    const wrapper = await shown();
    const labels = wrapper.findAll("[data-testid=overview-open-terminal]").map((button) => button.attributes("aria-label"));
    expect(new Set(labels).size).toBe(2);
    expect(wrapper.findAll("[data-testid=overview-waiting]")[1]?.text()).toContain("bbbbbbbb");
  });

  it("shows each project's state", async () => {
    served = {
      waiting: [],
      projects: [
        { key: "a", name: "me/app", working: 2, waiting: 1, idle: 0 },
        { key: "z", name: "me/zoo", working: 0, waiting: 0, idle: 3 },
      ],
    };
    const rows = (await shown()).findAll("[data-testid=overview-project]").map((row) => row.text());
    expect(rows[0]).toContain("1 waiting for you, 2 working");
    expect(rows[1]).toContain("Nothing in progress");
  });

  it("keeps what it had when a later read fails, and says it failed", async () => {
    served = { waiting: [asking("a")], projects: [] };
    const wrapper = await shown();
    served = null;
    await refreshOverview();
    await flushPromises();
    expect(wrapper.find("[data-testid=overview-failed]").exists()).toBe(true);
    expect(wrapper.findAll("[data-testid=overview-waiting]")).toHaveLength(1);
  });
});
