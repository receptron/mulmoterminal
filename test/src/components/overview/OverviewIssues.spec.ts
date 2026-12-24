// The issue queue on the Overview (#4308): what is held asks the user, the rest is a list to look at.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { PROMPT_UNSURE, type HeldReason, type QueuedIssue } from "../../../../common/issueQueue";
import { refreshOverview, waitingCount } from "../../../../src/composables/overviewStore";
import { registerNewTerminalHandler } from "../../../../src/composables/useNewTerminal";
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
let occupancy: { attached: boolean; runningKey: string | null } | null;
let listed: string[] | null;

beforeEach(() => {
  [served, isRead, status, posts] = [[], true, 200, []];
  [occupancy, listed] = [{ attached: false, runningKey: RUN.session }, []];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/overview") return new Response(JSON.stringify({ waiting: [], projects: [], issues: served }), { status: isRead ? 200 : 500 });
      if (url.startsWith("/api/sessions/occupancy")) return new Response(JSON.stringify({ id: RUN.session, ...occupancy }), { status: occupancy ? 200 : 500 });
      if (init?.method !== "POST")
        return new Response(JSON.stringify({ sessions: listed?.map((id) => ({ id, title: "t", mtime: 1 })) }), { status: listed ? 200 : 500 });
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

describe("the terminal of an implementer that has stopped", () => {
  const NOT_OPENED = "[data-testid=overview-issue-not-opened]";
  const cells: unknown[] = [];
  let unregister: () => void;
  beforeEach(() => {
    cells.length = 0;
    unregister = registerNewTerminalHandler(({ cell }) => void cells.push(cell));
    occupancy = { attached: false, runningKey: null };
    listed = [RUN.session];
  });
  afterEach(() => unregister());
  const opened = async (over: Partial<QueuedIssue> = {}) => {
    const wrapper = await shown([heldFor("session-ended", { run: RUN, ...over })]);
    await wrapper.get(TERMINAL).trigger("click");
    await flushPromises();
    return wrapper;
  };

  it("goes on with its conversation in its worktree", async () => {
    const wrapper = await opened();
    expect(cells).toEqual([expect.objectContaining({ session: RUN.session, cwd: "/wt/7" })]);
    expect(wrapper.find(NOT_OPENED).exists()).toBe(false);
  });

  it("goes on with a codex one, whose conversation is listed under another id", async () => {
    listed = ["99999999-2222-4333-8444-555555555555"];
    await opened({ agent: "codex" });
    expect(cells).toEqual([expect.objectContaining({ session: RUN.session, cwd: "/wt/7", agent: "codex" })]);
  });

  it.each<[string, () => void, string, Partial<QueuedIssue>]>([
    ["there is no conversation left", () => (listed = []), "no conversation left to go on with in /wt/7", {}],
    ["there is none of codex left", () => (listed = []), "no conversation left", { agent: "codex" }],
    ["only another one is there", () => (listed = ["99999999-2222-4333-8444-555555555555"]), "no conversation left", {}],
    ["the conversations cannot be read", () => (listed = null), "Could not check", {}],
    ["nothing says who holds it", () => (occupancy = null), "Could not check", {}],
  ])("starts nothing in its place when %s, and says so", async (_what, given, said, over) => {
    given();
    const wrapper = await opened(over);
    expect(cells).toEqual([]);
    expect(wrapper.get(NOT_OPENED).text()).toContain(said);
  });

  it("goes to it in the grid when somebody has it open", async () => {
    occupancy = { attached: true, runningKey: null };
    await opened();
    expect(cells).toEqual([]);
    expect(router.currentRoute.value).toMatchObject({ name: "terminals", query: { session: RUN.session } });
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
  const wrapper = await shown([heldFor("server-stopped", { run: RUN })]);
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
});

it("says that the queue could not be read, and nothing of it when it is empty", async () => {
  expect((await shown(null)).get("[data-testid=overview-issues]").text()).toContain("could not be read");
  expect((await shown([])).find("[data-testid=overview-issues]").exists()).toBe(false);
});
