// The issue queue on the Overview (#4308): what is held asks the user, the rest is a list to look at.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { HeldReason, QueuedIssue } from "../../../../common/issueQueue";
import { refreshOverview, waitingCount } from "../../../../src/composables/overviewStore";
import { router } from "../../../../src/router";

const OverviewPane = (await import("../../../../src/components/overview/OverviewPane.vue")).default;

const RUN = { session: "11111111-2222-4333-8444-555555555555", parent: null, worktree: "/wt/7", branch: "issue/7", startedAtMs: 1, isAssigned: true };
const issue = (number: number, over: Partial<QueuedIssue> = {}): QueuedIssue => ({
  ...{ repo: "me/app", issue: number, title: `Title ${number}`, agent: "claude", from: null, queuedAtMs: number, isApproved: false },
  ...{ state: "queued", beganAtMs: null, failedStarts: 0, run: null, held: null, isClosePending: false, detail: null },
  ...over,
});
const heldFor = (held: HeldReason, over: Partial<QueuedIssue> = {}): QueuedIssue => issue(7, { state: "held", held, ...over });

let served: QueuedIssue[] | null;
let isRead: boolean;
let status: number;
let posts: { url: string; body: unknown }[];

beforeEach(() => {
  [served, isRead, status, posts] = [[], true, 200, []];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/overview") return new Response(JSON.stringify({ waiting: [], projects: [], issues: served }), { status: isRead ? 200 : 500 });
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
  if (canStart) return;
  await wrapper.get(TERMINAL).trigger("click");
  await flushPromises();
  expect(router.currentRoute.value).toMatchObject({ name: "terminals", query: { session: RUN.session } });
});

it.each([
  ["may lack its first prompt, in the user's own language", { ...RUN, isAssigned: false }, "may not have been told", false],
  ["could not be closed, in the server's words", RUN, "as the server says it", true],
])("asks the user to look at one at work that %s, until they say that all is well", async (_what, run, said, isDetailShown) => {
  const asked = issue(7, { state: "running", run, detail: "as the server says it" });
  const wrapper = await shown([asked, issue(8, { state: "running", run: RUN })]);
  expect(waitingCount.value).toBe(1);
  expect(wrapper.get(CARD).text()).toContain(said);
  expect(wrapper.get(CARD).text().includes("as the server says it")).toBe(isDetailShown);
  expect([START, DROP].map((button) => wrapper.find(button).exists())).toEqual([false, false]);
  expect(wrapper.find(TERMINAL).exists()).toBe(true);
  expect(wrapper.findAll("[data-testid=overview-issue]")).toHaveLength(1);
  served = [issue(7, { state: "running", run: RUN })];
  await wrapper.get(SEEN).trigger("click");
  await flushPromises();
  expect(posts).toEqual([{ url: "/api/issue-queue/seen", body: { repo: "me/app", issue: 7 } }]);
  expect(wrapper.find(CARD).exists()).toBe(false);
});

it.each([
  [START, "start"],
  [DROP, "drop"],
])("sends the user's word once, for that issue, and goes when the list no longer holds it (%s)", async (button, act) => {
  const wrapper = await shown([heldFor("outsider")]);
  served = [];
  await Promise.all([wrapper.get(button).trigger("click"), wrapper.get(button).trigger("click")]);
  await flushPromises();
  expect(posts).toEqual([{ url: `/api/issue-queue/${act}`, body: { repo: "me/app", issue: 7 } }]);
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

it("does not offer an issue again from an old list, when it was not read since", async () => {
  const wrapper = await shown([heldFor("outsider")]);
  isRead = false;
  await wrapper.get(START).trigger("click");
  await flushPromises();
  await wrapper.get(DROP).trigger("click");
  await flushPromises();
  expect(posts).toHaveLength(1);
  expect(wrapper.get(CARD).text()).toContain("Saved.");
});

it("says that the queue could not be read, and nothing of it when it is empty", async () => {
  expect((await shown(null)).get("[data-testid=overview-issues]").text()).toContain("could not be read");
  expect((await shown([])).find("[data-testid=overview-issues]").exists()).toBe(false);
});
