// The issue queue on the Overview (#4308): what is held asks the user, the rest is a list to look at.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { goOnSeed, implementerSeed } from "../../../../common/implementerSeed";
import { PROMPT_UNSURE, revisionOf, type HeldReason, type QueuedIssue } from "../../../../common/issueQueue";
import { refreshOverview, waitingCount } from "../../../../src/composables/overviewStore";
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
let isAnswered: boolean;
let reads: ((issues: QueuedIssue[] | null) => void)[] | null;

beforeEach(() => {
  [served, isRead, status, posts] = [[], true, 200, []];
  [isAnswered, reads] = [true, null];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/overview") {
        const issues = reads ? await new Promise<QueuedIssue[] | null>((resolve) => reads?.push(resolve)) : served;
        return new Response(JSON.stringify({ waiting: [], projects: [], issues }), { status: isRead ? 200 : 500 });
      }
      posts.push({ url, body: JSON.parse(String(init?.body)) });
      if (!isAnswered) throw new TypeError("Failed to fetch");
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
const NOT_SAVED = "[data-testid=overview-issue-not-saved]";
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

it.each<[HeldReason, boolean, string | null]>([
  ["outsider", false, null],
  ["start-failed", false, null],
  ["moved", false, null],
  ["server-stopped", false, "may have begun"],
  ["server-stopped", true, "issue/7, in /wt/7"],
  ["closed-unmerged", true, "issue/7, in /wt/7"],
  ["session-ended", true, "issue/7, in /wt/7"],
])("offers to start one held as %s (with a run: %s) or to go on with it, and to take it off the list", async (held, isRun, place) => {
  const wrapper = await shown([heldFor(held, { run: isRun ? RUN : null, detail: "no space left" })]);
  const word = { outsider: "Start work", "start-failed": "Start work", "session-ended": "Go on", "server-stopped": isRun ? "Go on" : null };
  const expected = Object.entries(word).find(([reason]) => reason === held)?.[1] ?? null;
  expect(wrapper.find(START).exists()).toBe(expected !== null);
  if (expected !== null) expect(wrapper.get(START).text()).toContain(expected);
  const left = wrapper.find("[data-testid=overview-issue-work-left]");
  expect(left.exists()).toBe(place !== null);
  if (place !== null) expect(left.text()).toContain(place);
  expect(wrapper.find(TERMINAL).exists()).toBe(false);
  expect(wrapper.find(DROP).exists()).toBe(true);
  expect(wrapper.get(CARD).text()).toContain("no space left");
});

it("keeps the keyboard on the page when the issue it was at moves from the list to the cards", async () => {
  served = [issue(7)];
  const wrapper = mount(OverviewPane, { attachTo: document.body });
  await refreshOverview();
  await flushPromises();
  wrapper.get<HTMLElement>("[data-testid=overview-issues] [data-testid=overview-issue-link]").element.focus();
  served = [heldFor("start-failed")];
  await refreshOverview();
  await flushPromises();
  expect(document.activeElement?.tagName).toBe("H2");
  wrapper.unmount();
});

it("does not say of one that comes back what went wrong before it left the list", async () => {
  const wrapper = await shown([heldFor("outsider")]);
  status = 409;
  await wrapper.get(START).trigger("click");
  await flushPromises();
  await shown(null);
  expect(wrapper.find(NOT_SAVED).exists()).toBe(true);
  await shown([]);
  await shown([heldFor("outsider")]);
  expect(wrapper.find(CARD).exists()).toBe(true);
  expect(wrapper.find(NOT_SAVED).exists()).toBe(false);
});

it("goes to the terminal of one at work", async () => {
  const wrapper = await shown([issue(7, { state: "running", run: RUN, detail: "its cell would not close" })]);
  await wrapper.get(TERMINAL).trigger("click");
  await flushPromises();
  expect(router.currentRoute.value).toMatchObject({ name: "terminals", query: { session: RUN.session } });
});

it("gives the text to go on with for one that was interrupted, not that of before", async () => {
  const asked = issue(7, { state: "running", run: { ...RUN, isAssigned: false, timesGoneOn: 0 }, detail: PROMPT_UNSURE });
  const wrapper = await shown([asked]);
  expect(wrapper.get("[data-testid=overview-issue-seed]").text()).toBe(goOnSeed(asked, null));
  expect(wrapper.get(CARD).text()).toContain("may not have been told to go on");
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
  const seed = wrapper.find("[data-testid=overview-issue-seed]");
  expect(seed.exists() ? seed.text() : null).toBe(isUntold ? implementerSeed(asked, null) : null);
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

it.each([
  ["was refused", 409, true, "did not go through"],
  ["failed on the server", 500, true, "not certain"],
  ["had no answer", 200, false, "not certain"],
])("says so when it %s, and lets the user try again", async (_what, answered, isBack, said) => {
  const wrapper = await shown([heldFor("outsider")]);
  [status, isAnswered] = [answered, isBack];
  await wrapper.get(START).trigger("click");
  await flushPromises();
  expect(wrapper.get(NOT_SAVED).text()).toContain(said);
  [status, isAnswered, served] = [200, true, []];
  await wrapper.get(START).trigger("click");
  await flushPromises();
  expect(posts).toHaveLength(2);
});

it("waits for a list read after the word was sent, not for one asked for earlier, nor for those asked for later", async () => {
  const wrapper = await shown([heldFor("outsider")]);
  const list = [heldFor("outsider")];
  const answer = async (): Promise<void> => {
    reads?.shift()?.(list);
    await flushPromises();
  };
  reads = [];
  void refreshOverview();
  await wrapper.get(START).trigger("click");
  await flushPromises();
  await answer();
  expect(wrapper.get(CARD).text()).toContain("Saved.");
  void refreshOverview();
  await answer();
  expect(wrapper.get(CARD).text()).not.toContain("Saved.");
  await answer();
  reads = null;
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

it("does not offer it again either when the word was not saved and the list could not be read, though it says so at once", async () => {
  const wrapper = await shown([heldFor("outsider")]);
  [isRead, isAnswered] = [false, false];
  await wrapper.get(START).trigger("click");
  await flushPromises();
  expect(wrapper.get(NOT_SAVED).text()).toContain("not certain");
  await wrapper.get(START).trigger("click");
  await refreshOverview();
  await flushPromises();
  await wrapper.get(START).trigger("click");
  expect(posts).toHaveLength(1);
  [isRead, isAnswered] = [true, true];
  await refreshOverview();
  await flushPromises();
  await wrapper.get(START).trigger("click");
  await flushPromises();
  expect(posts).toHaveLength(2);
});

it("waits for a new list each time, also after one that could not be read", async () => {
  const wrapper = await shown([heldFor("outsider")]);
  isRead = false;
  await wrapper.get(START).trigger("click");
  await flushPromises();
  isRead = true;
  await refreshOverview();
  await flushPromises();
  reads = [];
  void refreshOverview();
  await wrapper.get(START).trigger("click");
  await flushPromises();
  reads.shift()?.([heldFor("outsider")]);
  await flushPromises();
  await wrapper.get(START).trigger("click");
  expect(posts).toHaveLength(2);
  expect(wrapper.get(CARD).text()).toContain("Saved.");
  reads.shift()?.([]);
  reads = null;
  await flushPromises();
});

it("shows what is left to know of one that waits, and of one that is done", async () => {
  const wrapper = await shown([issue(1, { detail: "disk full" }), issue(2, { state: "done", detail: "it was closed before it was started." }), issue(3)]);
  expect(wrapper.findAll("[data-testid=overview-issue-detail]").map((line) => line.text())).toEqual(["disk full", "it was closed before it was started."]);
});

it("names the project of an issue in its link", async () => {
  const wrapper = await shown([issue(7), issue(7, { repo: "me/other" })]);
  expect(wrapper.findAll("[data-testid=overview-issue-link]").map((link) => link.attributes("aria-label"))).toEqual(["me/app#7", "me/other#7"]);
});

it("keeps a decision under way when the issues alone could not be read, or the page was left, until they were read after it", async () => {
  const first = await shown([heldFor("outsider")]);
  served = null;
  await first.get(START).trigger("click");
  await flushPromises();
  expect(first.get(CARD).text()).toContain("Saved.");
  expect(first.get("[data-testid=overview-issues]").text()).toContain("could not be read");
  first.unmount();
  const again = await shown(null);
  expect(again.get(CARD).text()).toContain("Saved.");
  await again.get(DROP).trigger("click");
  expect(posts).toHaveLength(1);
  await shown([]);
  expect(again.find(CARD).exists()).toBe(false);
  await shown([heldFor("outsider")]);
  expect(again.get(CARD).text()).not.toContain("Saved.");
});

it("says that the queue could not be read, and nothing of it when it is empty", async () => {
  await shown([]);
  const unread = await shown(null);
  expect(unread.get("[data-testid=overview-issues]").text()).toContain("could not be read");
  expect(unread.text()).not.toContain("Nothing needs you");
  expect((await shown([])).find("[data-testid=overview-issues]").exists()).toBe(false);
});
