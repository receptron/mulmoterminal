// The issue queue on the Overview (#4308): what is held asks the user, the rest is a list to look at.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { PROMPT_UNSURE, revisionOf, type HeldReason, type ImplementerConversation, type QueuedIssue } from "../../../../common/issueQueue";
import { refreshOverview, waitingCount } from "../../../../src/composables/overviewStore";
import { gridSessionJump } from "../../../../src/composables/gridSessionJump";
import { registerSpawnedChatHandler, resetSpawnedChatQueue, type SpawnedChatRequest } from "../../../../src/composables/useSpawnedChat";
import { router } from "../../../../src/router";

const OverviewPane = (await import("../../../../src/components/overview/OverviewPane.vue")).default;

const RUN = { session: "11111111-2222-4333-8444-555555555555", parent: null, worktree: "/wt/7", branch: "issue/7", startedAtMs: 1, isAssigned: true };
const issue = (number: number, over: Partial<QueuedIssue> = {}): QueuedIssue => ({
  ...{ repo: "me/app", issue: number, title: `Title ${number}`, agent: "claude", from: null, queuedAtMs: number, isApproved: false },
  ...{ state: "queued", beganAtMs: over.run ? over.run.startedAtMs : null, failedStarts: 0, run: null, held: null, detail: null },
  ...over,
});
const heldFor = (held: HeldReason, over: Partial<QueuedIssue> = {}): QueuedIssue => issue(7, { state: "held", held, ...over });

let served: QueuedIssue[] | null;
let isRead: boolean;
let status: number;
let posts: { url: string; body: unknown }[];
let conversation: ImplementerConversation | null;
let answers: (() => void)[] | null;

beforeEach(() => {
  [served, isRead, status, posts] = [[], true, 200, []];
  [conversation, answers] = [{ state: "open", id: RUN.session, isAttached: false }, null];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/overview") return new Response(JSON.stringify({ waiting: [], projects: [], issues: served }), { status: isRead ? 200 : 500 });
      if (url === `/api/issue-queue/conversation?session=${RUN.session}`) {
        await new Promise<void>((resolve) => (answers ? answers.push(resolve) : resolve()));
        return new Response(JSON.stringify(conversation), { status: conversation ? 200 : 500 });
      }
      posts.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response("{}", { status });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const shown = async (issues: QueuedIssue[] | null) => {
  served = issues;
  const wrapper = mount(OverviewPane);
  await refreshOverview();
  await flushPromises();
  return wrapper;
};
const START = "[data-testid=overview-issue-start]";
const DROP = "[data-testid=overview-issue-drop]";
const TERMINAL = "[data-testid=overview-issue-terminal]";
const SEEN = "[data-testid=overview-issue-seen]";
const CARD = "[data-testid=overview-held-issue]";

it("asks about what is held, counts it as waiting, and lists the rest: at work, next, and done last, newest first", async () => {
  const wrapper = await shown([
    ...[issue(1), heldFor("outsider"), issue(2, { state: "running", run: RUN }), issue(3, { state: "starting" })],
    ...[10, 11, 12, 13, 14, 15].map((number) => issue(number, { state: "done" })),
  ]);
  expect(waitingCount.value).toBe(1);
  expect(wrapper.text()).toContain("Waiting for you: 1");
  expect(wrapper.findAll(CARD)).toHaveLength(1);
  const rows = wrapper.findAll("[data-testid=overview-issue]").map((row) => Number(/#(\d+)/.exec(row.text())?.[1]));
  expect(rows).toEqual([2, 3, 1, 15, 14, 13, 12, 11]);
  expect(wrapper.get("[data-testid=overview-issue-link]").attributes("href")).toBe("https://github.com/me/app/issues/7");
});

it.each<[HeldReason, boolean]>([
  ["outsider", true],
  ["start-failed", true],
  ["server-stopped", true],
  ["closed-unmerged", false],
  ["session-ended", false],
])("offers for one held as %s what helps: a start, or the terminal its work is in", async (held, canStart) => {
  const wrapper = await shown([heldFor(held, { run: canStart ? null : RUN, detail: "no space left" })]);
  expect(wrapper.find(START).exists()).toBe(canStart);
  expect(wrapper.find(TERMINAL).exists()).toBe(!canStart);
  expect(wrapper.find(DROP).exists()).toBe(true);
  expect(wrapper.get(CARD).text()).toContain("no space left");
});

describe("the terminal of an implementer", () => {
  const NOT_OPENED = "[data-testid=overview-issue-not-opened]";
  const placed: SpawnedChatRequest[] = [];
  let unregister: () => void;
  beforeEach(async () => {
    placed.length = 0;
    resetSpawnedChatQueue();
    unregister = registerSpawnedChatHandler((chat) => placed.push(chat) > 0);
    await router.push("/overview");
  });
  afterEach(() => {
    unregister();
    gridSessionJump.value = null;
  });
  const press = async () => {
    const wrapper = await shown([heldFor("session-ended", { agent: "codex", run: RUN })]);
    await wrapper.get(TERMINAL).trigger("click");
    await flushPromises();
    return wrapper;
  };
  const RESUMED = "99999999-2222-4333-8444-555555555555";

  it("goes on with what the server found, in its worktree", async () => {
    conversation = { state: "open", id: RESUMED, isAttached: false };
    const wrapper = await press();
    expect(placed).toEqual([{ id: RESUMED, agent: "codex", draft: false, resumedIn: "/wt/7" }]);
    expect(router.currentRoute.value.name).toBe("terminals");
    expect(wrapper.find(NOT_OPENED).exists()).toBe(false);
  });

  it.each([RUN.session, RESUMED])("goes to the cell here that is connected to it (%s)", async (id) => {
    gridSessionJump.value = { has: () => true, holds: (session) => session === id, goTo: vi.fn(), goToSlot: vi.fn() };
    conversation = { state: "open", id, isAttached: true };
    await press();
    expect(placed).toEqual([]);
    expect(router.currentRoute.value).toMatchObject({ name: "terminals", query: { session: id } });
  });

  it.each<[string, ImplementerConversation | null, string]>([
    ["there is no conversation left", { state: "missing" }, "no conversation left to go on with in /wt/7"],
    ["its worktree was removed", { state: "gone" }, "on the branch issue/7"],
    ["another window has it", { state: "open", id: RUN.session, isAttached: true }, "another window"],
    ["the server cannot tell", null, "Could not check"],
  ])("opens nothing when %s, and says so", async (_what, given, said) => {
    conversation = given;
    const wrapper = await press();
    expect(placed).toEqual([]);
    expect(wrapper.get(NOT_OPENED).text()).toContain(said);
    expect(router.currentRoute.value.name).not.toBe("terminals");
  });

  it("is asked for once, and leaves the screen to the user who has gone elsewhere since", async () => {
    answers = [];
    const wrapper = await press();
    await wrapper.get(TERMINAL).trigger("click");
    expect(answers).toHaveLength(1);
    window.dispatchEvent(new Event("pointerdown"));
    await router.push("/files");
    answers.forEach((answer) => answer());
    await flushPromises();
    expect(placed).toEqual([expect.objectContaining({ id: RUN.session, aside: true })]);
    expect(router.currentRoute.value.path).toBe("/files");
  });
});

it.each([
  ["may lack its first prompt, in the user's own language", PROMPT_UNSURE, true, false],
  ["could not be closed, in the server's words", "as the server says it", false, true],
  ["may lack its first prompt and could not be closed", `as the server says it ${PROMPT_UNSURE}`, true, true],
])("asks the user to look at one at work that %s, until they say that all is well", async (_what, detail, isUntold, isDetailShown) => {
  const asked = issue(7, { state: "running", run: { ...RUN, isAssigned: false }, detail });
  const wrapper = await shown([asked, issue(8, { state: "running", run: RUN })]);
  expect(waitingCount.value).toBe(1);
  expect(wrapper.get(CARD).text().includes("may not have been told")).toBe(isUntold);
  expect(wrapper.get(CARD).text()).not.toContain(PROMPT_UNSURE);
  expect(wrapper.get(CARD).text().includes("as the server says it")).toBe(isDetailShown);
  expect([START, DROP].map((button) => wrapper.find(button).exists())).toEqual([false, false]);
  expect(wrapper.find(TERMINAL).exists()).toBe(true);
  expect(wrapper.findAll("[data-testid=overview-issue]")).toHaveLength(1);
  served = [issue(7, { state: "running", run: RUN })];
  await wrapper.get(SEEN).trigger("click");
  await flushPromises();
  expect(posts).toEqual([{ url: "/api/issue-queue/seen", body: { repo: "me/app", issue: 7, revision: revisionOf(asked) } }]);
  expect(wrapper.find(CARD).exists()).toBe(false);
});

it.each([
  [START, "start"],
  [DROP, "drop"],
])("sends the user's word once, for that issue, and goes when the list no longer holds it (%s)", async (button, act) => {
  const item = heldFor("outsider");
  const wrapper = await shown([item]);
  served = [];
  await Promise.all([wrapper.get(button).trigger("click"), wrapper.get(button).trigger("click")]);
  await flushPromises();
  expect(posts).toEqual([{ url: `/api/issue-queue/${act}`, body: { repo: "me/app", issue: 7, revision: revisionOf(item) } }]);
  expect(wrapper.find(CARD).exists()).toBe(false);
});

it("says when it did not go through, and lets the user try again", async () => {
  const wrapper = await shown([heldFor("outsider")]);
  status = 409;
  await wrapper.get(START).trigger("click");
  await flushPromises();
  expect(wrapper.find("[data-testid=overview-issue-refused]").exists()).toBe(true);
  status = 200;
  served = [];
  await wrapper.get(START).trigger("click");
  await flushPromises();
  expect(posts).toHaveLength(2);
});

it("asks again about one that is held anew after it was let go", async () => {
  const wrapper = await shown([heldFor("start-failed", { detail: "disk full" })]);
  served = [heldFor("start-failed", { detail: "still full" })];
  await wrapper.get(START).trigger("click");
  await flushPromises();
  expect(wrapper.get(CARD).text()).toContain("still full");
  await wrapper.get(START).trigger("click");
  await flushPromises();
  expect(posts).toHaveLength(2);
});

it("offers to start one that the server stopped during, though a session was made for it", async () => {
  const wrapper = await shown([heldFor("server-stopped", { run: { ...RUN, isAssigned: false } })]);
  expect([START, TERMINAL].map((button) => wrapper.find(button).exists())).toEqual([true, false]);
});

it("does not offer an issue again from an old list, when it was not read since", async () => {
  const wrapper = await shown([heldFor("outsider")]);
  isRead = false;
  await wrapper.get(START).trigger("click");
  await flushPromises();
  await wrapper.get(DROP).trigger("click");
  await flushPromises();
  expect(posts).toHaveLength(1);
  expect(wrapper.get(CARD).text()).toContain("Saved.");
  isRead = true;
  await refreshOverview();
  await flushPromises();
  await wrapper.get(DROP).trigger("click");
  await flushPromises();
  expect(posts).toHaveLength(2);
});

it("shows what is left to know of one that waits, and of one that is done", async () => {
  const wrapper = await shown([issue(1, { detail: "disk full" }), issue(2, { state: "done", detail: "it was closed before it was started." }), issue(3)]);
  expect(wrapper.findAll("[data-testid=overview-issue-detail]").map((line) => line.text())).toEqual(["disk full", "it was closed before it was started."]);
});

it("names the project of an issue in its link", async () => {
  const wrapper = await shown([issue(7), issue(7, { repo: "me/other" })]);
  expect(wrapper.findAll("[data-testid=overview-issue-link]").map((link) => link.attributes("aria-label"))).toEqual(["me/app#7", "me/other#7"]);
});

it("says that the queue could not be read, and nothing of it when it is empty", async () => {
  const unread = await shown(null);
  expect(unread.get("[data-testid=overview-issues]").text()).toContain("could not be read");
  expect(unread.text()).not.toContain("Nothing needs you");
  expect((await shown([])).find("[data-testid=overview-issues]").exists()).toBe(false);
});
