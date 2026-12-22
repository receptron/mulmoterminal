// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildOverview, projectOf, stoppedOnDialog, type ObservedSession } from "../../../../server/session/overview/buildOverview.js";
import { IDLE_PROMPT_EVENT } from "../../../../server/session/activity/activity-hook.js";
import { readOverviewBody } from "../../../../common/overview.js";

const seen = (over: Partial<ObservedSession> = {}): ObservedSession => ({
  session: "s1",
  cwd: "/w/app",
  repo: "me/app",
  title: "a title",
  working: false,
  blocked: false,
  question: null,
  answerable: true,
  changedAtMs: 1,
  ...over,
});

const question = {
  sessionId: "s1",
  toolUseId: "t1",
  questions: [{ question: "Which way?", header: "Way", options: [{ label: "Left" }, { label: "Right" }], multiSelect: false }],
};

describe("stoppedOnDialog", () => {
  it.each([
    ["an open question, whatever the newest hook", 1, "PostToolUse", false, true],
    ["a permission prompt", 0, "Notification", false, true],
    ["Claude's idle nudge", 0, IDLE_PROMPT_EVENT, false, false],
    ["a finished turn whose record still says blocked", 0, "Stop", true, false],
    ["nothing heard since a restart, recorded as blocked", 0, undefined, true, true],
    ["nothing heard and nothing recorded", 0, undefined, false, false],
  ])("%s", (_name, openQuestions, newestHookEvent, recordedAsBlocked, expected) => {
    expect(stoppedOnDialog({ openQuestions, newestHookEvent, recordedAsBlocked })).toBe(expected);
  });
});

describe("projectOf", () => {
  it("makes clones and worktrees of one repository one project, whatever the case of its name", () => {
    expect(projectOf("/w/app2", "Me/App").key).toBe(projectOf("/x/worktrees/app-0123abcd/issue-1", "me/app").key);
  });
  it("keeps two directories with no remote apart, though they share a name", () => {
    const [a, b] = [projectOf("/a/app", null), projectOf("/b/app", null)];
    expect(a.name).toBe("app");
    expect(a.key).not.toBe(b.key);
  });
  it("names a remote-less worktree by its repository, and survives an empty path", () => {
    expect(projectOf("/x/worktrees/app-0123abcd/task", null).name).toBe("app");
    expect(projectOf("", null)).toEqual({ key: "", name: "" });
  });
});

describe("buildOverview", () => {
  it("answers empty lists for no sessions", () => {
    expect(buildOverview([])).toEqual({ waiting: [], projects: [] });
  });

  it("lists the stopped ones longest wait first, an unknown wait last", () => {
    const sessions = [
      seen({ session: "late", blocked: true, changedAtMs: 20 }),
      seen({ session: "unknown", blocked: true, changedAtMs: null }),
      seen({ session: "running", working: true }),
      seen({ session: "early", blocked: true, changedAtMs: 10 }),
    ];
    expect(buildOverview(sessions).waiting.map((row) => row.session)).toEqual(["early", "late", "unknown"]);
  });

  it("counts each session once, a stopped one as waiting even mid-turn", () => {
    const sessions = [
      seen({ blocked: true, working: true }),
      seen({ session: "s2", working: true }),
      seen({ session: "s3" }),
      seen({ session: "s4", repo: "me/zoo" }),
    ];
    expect(buildOverview(sessions).projects).toEqual([
      { key: "me/app", name: "me/app", working: 1, waiting: 1, idle: 1 },
      { key: "me/zoo", name: "me/zoo", working: 0, waiting: 0, idle: 1 },
    ]);
  });

  it("is read back whole by the browser's reader", () => {
    const built = buildOverview([seen({ blocked: true, question }), seen({ session: "s2", blocked: true, answerable: false })]);
    expect(readOverviewBody(JSON.parse(JSON.stringify(built)))).toEqual(built);
  });
});

describe("readOverviewBody", () => {
  it.each([
    [null],
    [{}],
    [{ waiting: [], projects: {} }],
    [{ waiting: [{ session: "s1" }], projects: [] }],
    [{ waiting: [{ session: "s1", project: "p", title: "", answerable: true, question: { bad: true } }], projects: [] }],
    [{ waiting: [], projects: [{ key: "k", name: "n", working: -1, waiting: 0, idle: 0 }] }],
  ])("refuses %j rather than dropping a row", (body) => {
    expect(readOverviewBody(body)).toBeNull();
  });
});
