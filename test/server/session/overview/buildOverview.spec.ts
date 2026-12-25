// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildOverview, projectOf, type ObservedSession } from "../../../../server/session/overview/buildOverview.js";
import { readOverviewBody } from "../../../../common/overview.js";

const repo = (name: string, key = name) => ({ key, name });
const seen = (over: Partial<ObservedSession> = {}): ObservedSession => ({
  session: "s1",
  cwd: "/w/app",
  repo: repo("me/app"),
  title: "a title",
  working: false,
  blocked: false,
  question: null,
  answerable: true,
  waitingSinceMs: 1,
  asked: null,
  ...over,
});

const question = {
  sessionId: "s1",
  toolUseId: "t1",
  questions: [{ question: "Which way?", header: "Way", options: [{ label: "Left" }, { label: "Right" }], multiSelect: false }],
};

describe("projectOf", () => {
  it("makes clones and worktrees of one repository one project", () => {
    expect(projectOf("/w/app2", repo("Me/App", "me/app")).key).toBe(projectOf("/x/worktrees/app-0123abcd/issue-1", repo("me/app")).key);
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
      seen({ session: "late", blocked: true, waitingSinceMs: 20 }),
      seen({ session: "unknown", blocked: true, waitingSinceMs: null }),
      seen({ session: "running", working: true }),
      seen({ session: "early", blocked: true, waitingSinceMs: 10 }),
    ];
    expect(buildOverview(sessions).waiting.map((row) => row.session)).toEqual(["early", "late", "unknown"]);
  });

  it("lists those that wait since the same moment in one order, however they are read", () => {
    const sessions = ["b", "c", "a"].map((session) => seen({ session, blocked: true, waitingSinceMs: 5 }));
    expect(buildOverview(sessions).waiting.map((row) => row.session)).toEqual(["a", "b", "c"]);
  });

  it("counts each session once, a stopped one as waiting even mid-turn", () => {
    const sessions = [
      seen({ blocked: true, working: true }),
      seen({ session: "s2", working: true }),
      seen({ session: "s3" }),
      seen({ session: "s4", repo: repo("me/zoo") }),
    ];
    expect(buildOverview(sessions).projects).toEqual([
      { key: "me/app", name: "me/app", working: 1, waiting: 1, idle: 1 },
      { key: "me/zoo", name: "me/zoo", working: 0, waiting: 0, idle: 1 },
    ]);
  });

  it("names a project once, however its clones spell the remote", () => {
    const built = buildOverview([seen({ repo: repo("Me/App", "me/app") }), seen({ session: "s2", repo: repo("me/app"), blocked: true })]);
    expect(built.projects.map((row) => row.name)).toEqual(["Me/App"]);
    expect(built.waiting[0]?.project).toBe("Me/App");
  });

  it("tells two remote-less directories of one name apart, on the card and on the row alike", () => {
    const built = buildOverview([seen({ cwd: "/a/app", repo: null, blocked: true }), seen({ session: "s2", cwd: "/b/app", repo: null })]);
    expect(built.projects.map((row) => row.name)).toEqual(["/a/app", "/b/app"]);
    expect(built.waiting[0]?.project).toBe("/a/app");
  });

  it("is read back whole by the browser's reader", () => {
    const built = buildOverview([seen({ blocked: true, question }), seen({ session: "s2", blocked: true, answerable: false })]);
    expect(readOverviewBody(JSON.parse(JSON.stringify(built)))).toEqual({ ...built, issues: [] });
  });
});

describe("readOverviewBody", () => {
  it.each([
    [null],
    [{}],
    [{ waiting: [], projects: {} }],
    [{ waiting: [{ session: "s1" }], projects: [] }],
    [{ waiting: [{ session: "s1", project: "p", title: "", answerable: true, question: { bad: true } }], projects: [] }],
    [{ waiting: [{ session: "other", project: "p", title: "", answerable: true, question }], projects: [] }],
    [{ waiting: [], projects: [{ key: "k", name: "n", working: -1, waiting: 0, idle: 0 }] }],
    [{ waiting: [], projects: [], issues: [{ repo: "o/r" }] }],
    [{ waiting: [], projects: [], issues: {} }],
  ])("refuses %j rather than dropping a row", (body) => {
    expect(readOverviewBody(body)).toBeNull();
  });

  it("lists a question put with askUser by its own time, beside its session's dialog, and passes its reader", () => {
    const asked = {
      id: "q1",
      session: "s1",
      decision: "Which side?",
      background: "New button",
      options: [
        { label: "Left", consequence: "a" },
        { label: "Right", consequence: "b" },
      ],
      recommended: 0,
      reason: "First",
      figure: null,
      askedAtMs: 5,
      status: "open" as const,
      attempts: 0,
    };
    const built = buildOverview([seen({ asked, blocked: true, waitingSinceMs: 9 }), seen({ session: "s2", blocked: true, waitingSinceMs: 7 })]);
    expect(built.waiting.map((row) => [row.session, row.asked?.id ?? null])).toEqual([
      ["s1", "q1"],
      ["s2", null],
      ["s1", null],
    ]);
    expect(built.projects[0]).toMatchObject({ waiting: 2, idle: 0 });
    expect(
      buildOverview([seen({ asked, title: "Add a button", cwd: "/w/shop", repo: repo("Me/Shop", "me/shop"), question, answerable: false })]).waiting,
    ).toEqual([{ session: "s1", project: "Me/Shop", title: "Add a button", question: null, answerable: true, asked }]);
    expect(buildOverview([seen({ asked })]).projects[0]).toMatchObject({ waiting: 1, idle: 0 });
    expect(readOverviewBody(JSON.parse(JSON.stringify(built)))).toEqual({ ...built, issues: [] });
    const older = { ...built.waiting[1], asked: undefined };
    expect(readOverviewBody({ ...built, waiting: [older] })?.waiting[0]?.asked).toBeNull();
    expect(readOverviewBody({ ...built, waiting: [{ ...older, asked: {} }] })).toBeNull();
    expect(readOverviewBody({ ...built, waiting: [{ ...built.waiting[0], asked: { ...asked, decision: 5 } }] })).toBeNull();
    expect(readOverviewBody({ ...built, waiting: [{ ...built.waiting[2], question: { ...question, toolUseId: 5 } }] })).toBeNull();
    expect(readOverviewBody({ ...built, waiting: [{ ...built.waiting[0], session: "s2" }] })).toBeNull();
  });
});
