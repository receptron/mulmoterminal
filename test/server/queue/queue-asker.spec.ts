// @vitest-environment node
// Who may have which issue worked on, for every asker, author, age and state of the issue.
import { describe, expect, it } from "vitest";
import type { QueuedIssue } from "../../../common/issueQueue.js";
import { NO_SUCH_ISSUE, type IssueFacts } from "../../../server/git/issue-facts.js";
import { admit, askerOf, claimed, directRefusal, done, hold, started } from "../../../server/queue/queue-rules.js";
import { ask, NOW } from "./queue-world.js";

const RUN = { session: "s-1", parent: null, worktree: "/wt/1", branch: "issue/1", startedAtMs: NOW };
const waiting = claimed(ask(1), undefined, { nowMs: NOW, from: null });
const atWork = started(waiting, RUN, null);
const nobody = new Map<string, QueuedIssue>();
const askers = {
  user: askerOf(nobody, "cell", { isUsers: true }),
  helper: askerOf(nobody, "cell"),
  implementer: askerOf(new Map([["o/r#1", atWork]]), "s-1"),
};

const written = (createdAtMs: number, isFromInside: boolean): IssueFacts => ({
  ...{ title: "Fix it", isOpen: true, isPullRequest: false },
  ...{ isFromInside, createdAtMs },
});
const facts = {
  "new from inside": written(NOW + 5000, true),
  "old from inside": written(NOW - 5000, true),
  "new from outside": written(NOW + 5000, false),
  "old from outside": written(NOW - 5000, false),
  closed: { ...written(NOW + 5000, true), isOpen: false },
  "a pull request": { ...written(NOW + 5000, true), isPullRequest: true },
  "not to be found": NO_SUCH_ISSUE,
  "not answered for": null,
} as const;

const queued: QueuedIssue = { ...waiting, issue: 7, title: "Fix it", state: "queued" };
const states = {
  "not in the queue": undefined,
  queued,
  "queued and approved": { ...queued, isApproved: true },
  "done, with an approval left": { ...done(queued), isApproved: true },
  held: hold(queued, "outsider"),
  running: { ...started(queued, RUN, null), issue: 7 },
};

type Who = keyof typeof askers;
type What = keyof typeof facts;
type State = keyof typeof states;
const STATES: State[] = ["not in the queue", "queued", "queued and approved", "done, with an approval left", "held", "running"];

const OLD = "older than your work";
const OUT = "somebody outside";
const YES = null;
const FIXED: [What, string][] = [
  ["closed", "is closed"],
  ["a pull request", "is a pull request"],
  ["not to be found", "GitHub shows no"],
  ["not answered for", "GitHub did not say"],
];

it("is not started on an approval of what was called something else", () => {
  const renamed = { facts: { ...facts["new from outside"], title: "Do something else" }, existing: states["queued and approved"] };
  expect(directRefusal(ask(7), askers.helper, renamed)).toContain(OUT);
});

describe("a direct start that is not the user's", () => {
  // What is said in each of STATES; null starts it.
  const rows: [Who, What, (string | null)[]][] = [
    ["helper", "new from inside", [YES, YES, YES, YES, "is held for the user", "is being settled"]],
    ["helper", "old from inside", [YES, YES, YES, YES, "is held for the user", "is being settled"]],
    ["helper", "new from outside", [OUT, OUT, YES, OUT, "is held for the user", "is being settled"]],
    ["helper", "old from outside", [OUT, OUT, YES, OUT, "is held for the user", "is being settled"]],
    ["implementer", "new from inside", [YES, YES, YES, YES, "is held for the user", "is being settled"]],
    ["implementer", "old from inside", [OLD, OLD, OLD, OLD, "is held for the user", "is being settled"]],
    ["implementer", "new from outside", [OUT, OUT, YES, OUT, "is held for the user", "is being settled"]],
    ["implementer", "old from outside", [OLD, OLD, OLD, OLD, "is held for the user", "is being settled"]],
    ...(["helper", "implementer"] as const).flatMap((who) =>
      FIXED.map(([what, said]): [Who, What, string[]] => [who, what, [said, said, said, said, "is held for the user", "is being settled"]]),
    ),
  ];

  it.each(rows)("by a %s, of an issue that is %s", (who, what, said) => {
    STATES.forEach((state, index) => {
      const refused = directRefusal(ask(7), askers[who], { facts: facts[what], existing: states[state] });
      const expected = said[index];
      if (expected === null) expect(refused, state).toBeNull();
      else expect(refused, state).toContain(expected);
    });
  });
});

describe("putting an issue in the queue", () => {
  const rows: [Who, What, string][] = [
    ["user", "new from inside", "queued"],
    ["user", "old from inside", "queued"],
    ["user", "new from outside", "held"],
    ["user", "old from outside", "held"],
    ["implementer", "new from inside", "queued"],
    ["implementer", "old from inside", OLD],
    ["implementer", "new from outside", "held"],
    ["implementer", "old from outside", OLD],
    ...(["new from inside", "old from inside", "new from outside", "old from outside"] as const).map((what): [Who, What, string] => ["helper", what, "Only "]),
    ...(["user", "helper", "implementer"] as const).flatMap((who) => FIXED.map(([what, said]): [Who, What, string] => [who, what, said])),
  ];

  it.each(rows)("by a %s, that is %s: %s", (who, what, outcome) => {
    (["not in the queue", "done, with an approval left"] as const).forEach((state) => {
      const admission = admit(ask(7), askers[who], { facts: facts[what], existing: states[state], nowMs: NOW });
      if (!admission.ok) return expect(admission.error, state).toContain(outcome);
      expect(admission.item, state).toMatchObject({ state: outcome, isApproved: false, title: "Fix it", held: outcome === "held" ? "outsider" : null });
      return expect(admission.item.from).toBe(who === "implementer" ? "o/r#1" : null);
    });
  });

  it.each<[State, string]>([
    ["queued", "is in the queue already (queued)"],
    ["queued and approved", "is in the queue already (queued)"],
    ["held", "held for the user"],
    ["running", "is in the queue already (running)"],
  ])("does nothing for one that is %s", (state, said) => {
    const admission = admit(ask(7), askers.user, { facts: facts["new from inside"], existing: states[state], nowMs: NOW });
    expect(admission).toEqual({ ok: false, error: expect.stringContaining(said) });
  });
});
