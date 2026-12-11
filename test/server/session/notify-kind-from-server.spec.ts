// @vitest-environment node
import { describe, it, expect } from "vitest";
import { activityHookEffects, type ActivityEffect, type TurnFacts } from "../../../server/session/activity/activity-hook";
import { nextActivity, nextBackgroundActivity, nextDialogActivity, sessionRow } from "../../../server/session/activity/activity-transition";
import { activityStatus } from "../../../src/components/attentionStatus";
import type { Activity } from "../../../server/session/types";
import { notifyKindOf, type ActivityState } from "../../../src/composables/notifyKind";
import type { NotifyKind } from "../../../common/notifyKinds";

// What the beep DOES, driven by what the server actually publishes.
//
// It lives under test/server/ despite testing a src/ module: notifyKind.ts is pure TypeScript
// with no DOM in it, so it runs under node, and importing the server's rules into the app's
// test project would pull @types/node into a browser program (which retypes window.setTimeout
// and breaks unrelated components).
//
// notifyKind.spec.ts checks the decision against rows written by hand, which is only ever as
// right as the author's memory of the server. This file removes that gap: it runs the real
// server rules (activityHookEffects deciding the flag changes, nextActivity deciding which of
// them publish at all) and feeds their output to the real client decision.
//
// It exists because of a regression that shipped past hand-written rows. A background Stop
// applies { waiting: true } then { working: false }; the second publishes NOTHING when the
// working flag was already false, and a decision keyed on that flag dropping made exactly
// those turns silent. The bug was invisible in a test that hand-wrote both rows, because the
// author wrote the row the server would not have sent.
//
// A turn that ends must make exactly ONE sound — never two (eight parallel sessions is what
// made #873 a problem in the first place) and never zero.

const SESSION = "s1";

/** The record one effect makes, as the lifecycle decides it (setWorking / setWaiting / raiseDialog / setBackground). */
function nextFor(prev: Activity, effect: ActivityEffect, event: string, now: number): Activity | null {
  if (effect.kind === "dialog") return nextDialogActivity(prev, now);
  if (effect.kind === "background") return nextBackgroundActivity(prev, effect.count, event, now);
  return nextActivity(prev, effect.kind === "working" ? { working: effect.value } : { waiting: effect.value }, event, now);
}

/** Feed a hook through the server's rules and return the rows it would publish. */
function publish(state: { activity: Activity }, event: string, active: boolean, type?: string, turn?: TurnFacts): ReturnType<typeof sessionRow>[] {
  const rows: ReturnType<typeof sessionRow>[] = [];
  let clock = 1;
  for (const effect of activityHookEffects(event, active, type, turn)) {
    const next = nextFor(state.activity, effect, event, clock++);
    // Null is the server declining to publish — an unchanged flag never reaches a subscriber,
    // which is the whole trap this file exists for.
    if (!next) continue;
    state.activity = next;
    rows.push(sessionRow(SESSION, next, "/repo", {}));
  }
  return rows;
}

/** The kinds a run of hooks makes the client beep, in order. */
type Hook = { event: string; active: boolean; type?: string; turn?: TurnFacts };

function kindsFor(hooks: Hook[], from: Activity = {}): NotifyKind[] {
  const state = { activity: from };
  const prev = new Map<string, ActivityState>();
  // Seed the baseline the same way a live page does: the client is already subscribed and has
  // seen this session before the turn starts.
  prev.set(SESSION, { working: from.working ?? false, waiting: from.waiting ?? false, event: from.event ?? null, announced: false });
  const kinds: NotifyKind[] = [];
  for (const hook of hooks) {
    for (const row of publish(state, hook.event, hook.active, hook.type, hook.turn)) {
      const kind = notifyKindOf(prev, row);
      if (kind) kinds.push(kind);
    }
  }
  return kinds;
}

/** The status the UI derives from the last row a run of hooks published. */
function statusAfter(hooks: Hook[]) {
  const state = { activity: {} as Activity };
  hooks.forEach((h) => publish(state, h.event, h.active, h.type, h.turn));
  const a = state.activity;
  return activityStatus(a.working ?? false, a.waiting ?? false, a.event, a.background ?? 0);
}

const turn = (active: boolean) => [
  { event: "UserPromptSubmit", active },
  { event: "PreToolUse", active },
  { event: "PostToolUse", active },
  { event: "Stop", active },
];

describe("what the server publishes, and what it makes the beep do", () => {
  it("beeps once for a turn finishing on a cell the user is NOT watching", () => {
    expect(kindsFor(turn(false))).toEqual(["finished"]);
  });

  it("beeps once for a turn finishing on the pane the user IS watching", () => {
    expect(kindsFor(turn(true))).toEqual(["finished"]);
  });

  // The regression. The working flag is what a turn's start sets; when it was never set — a
  // Stop arriving on a session the server does not currently believe is working — the second
  // row is never published and the first is all there is.
  it("beeps once for a Stop with no working flag to drop", () => {
    expect(kindsFor([{ event: "Stop", active: false }])).toEqual(["finished"]);
    expect(kindsFor([{ event: "Stop", active: false }], { working: false, waiting: false })).toEqual(["finished"]);
  });

  it("beeps once when a session blocks on input", () => {
    expect(
      kindsFor([
        { event: "UserPromptSubmit", active: false },
        { event: "Notification", active: false },
      ]),
    ).toEqual(["waiting"]);
  });

  it("beeps once per prompt, not once per repeated Notification", () => {
    const hooks = [
      { event: "UserPromptSubmit", active: false },
      { event: "Notification", active: false },
      { event: "Notification", active: false },
      { event: "Notification", active: false },
    ];
    expect(kindsFor(hooks)).toEqual(["waiting"]);
  });

  it("says nothing at all while a turn is merely running", () => {
    const hooks = [
      { event: "UserPromptSubmit", active: false },
      { event: "PreToolUse", active: false },
      { event: "PostToolUse", active: false },
      { event: "PostToolUseFailure", active: false },
    ];
    expect(kindsFor(hooks)).toEqual([]);
  });

  // A blocked turn the user answers, which then finishes: they are told twice because those
  // are two different moments, and the kinds differ so the two sounds do too.
  it("distinguishes the block from the finish in one turn", () => {
    const hooks = [
      { event: "UserPromptSubmit", active: false },
      { event: "Notification", active: false },
      { event: "PostToolUse", active: false },
      { event: "Stop", active: false },
    ];
    expect(kindsFor(hooks)).toEqual(["waiting", "finished"]);
  });

  it("never reports a finished turn as waiting, whichever cell it is on", () => {
    for (const active of [true, false]) expect(kindsFor(turn(active))).not.toContain("waiting");
  });

  // The property the regression broke, stated directly so a future change to activityHookEffects
  // cannot quietly take the sound away again: whenever a Stop publishes ANYTHING, it is heard
  // exactly once — never twice from its two rows, never zero because only one of them arrived.
  //
  // "Whenever it publishes anything" is the honest bound, not a hedge. A Stop on the pane the
  // user is watching applies only { working: false }, and an unchanged flag publishes nothing —
  // so a Stop there with no working flag set produces NO row at all, and no client decision can
  // recover a sound from it. That gap is the server's; it is asserted below rather than left
  // implicit, so a change that closes it shows up here.
  const RUNS = [
    ["a full turn", (active: boolean) => turn(active)],
    [
      "a turn with no tool calls",
      (active: boolean) => [
        { event: "UserPromptSubmit", active },
        { event: "Stop", active },
      ],
    ],
    ["a bare Stop", (active: boolean) => [{ event: "Stop", active }]],
    [
      "a turn that asked first",
      (active: boolean) => [
        { event: "UserPromptSubmit", active },
        { event: "Notification", active },
        { event: "Stop", active },
      ],
    ],
  ] as const;

  it.each([
    ["watched cell", true],
    ["background cell", false],
  ])("sounds a finish exactly once per published Stop on a %s", (_label, active) => {
    for (const [label, build] of RUNS) {
      const hooks = build(active);
      const published = kindsFor(hooks);
      // Did the server emit a row for the Stop at all?
      const state = { activity: {} as Activity };
      hooks.slice(0, -1).forEach((h) => publish(state, h.event, h.active));
      const stopRows = publish(state, "Stop", active);
      const expected = stopRows.length ? 1 : 0;
      expect({ run: label, finishes: published.filter((k) => k === "finished").length }).toEqual({ run: label, finishes: expected });
    }
  });

  it("is the WATCHED pane, and only it, that can swallow a bare Stop", () => {
    expect(publish({ activity: {} }, "Stop", true)).toHaveLength(0);
    expect(publish({ activity: {} }, "Stop", false)).not.toHaveLength(0);
  });
});

// A tiled cell's finished turn stays unread: `waiting` is still set when the next prompt starts a
// turn. A dialog in that turn used to ask for `waiting: true` again, which publishes nothing, so the
// row kept its old label and the chat read it as a running turn instead of a dialog.
describe("a dialog in a turn begun over an unread mark", () => {
  const unreadThenPrompt = [
    { event: "Stop", active: false },
    { event: "UserPromptSubmit", active: false },
  ];

  it("reads blocked once the dialog opens", () => {
    expect(statusAfter([...unreadThenPrompt, { event: "Notification", active: false, type: "permission_prompt" }])).toBe("blocked");
    expect(statusAfter([...unreadThenPrompt, { event: "Notification", active: false }])).toBe("blocked");
  });

  it("publishes the row that says so", () => {
    const state = { activity: {} as Activity };
    unreadThenPrompt.forEach((h) => publish(state, h.event, h.active));
    const rows = publish(state, "Notification", false, "permission_prompt");
    expect(rows).toEqual([expect.objectContaining({ working: true, waiting: true, event: "Notification" })]);
  });

  // The idle nudge holds no dialog; over an unread turn it must not turn "done" into "blocked".
  it("leaves an unread finished turn done when only the idle nudge arrives", () => {
    expect(
      statusAfter([
        { event: "Stop", active: false },
        { event: "Notification", active: false, type: "idle_prompt" },
      ]),
    ).toBe("done");
  });

  it("reads done again once the turn that asked finishes", () => {
    const hooks = [...unreadThenPrompt, { event: "Notification", active: false }, { event: "PostToolUse", active: false }, { event: "Stop", active: false }];
    expect(statusAfter(hooks)).toBe("done");
  });

  // The beep keys on the attention flag rising, which it does not do here — so the relabel adds no
  // sound, and the two finished turns are still heard once each.
  it("adds no sound of its own", () => {
    const hooks = [...unreadThenPrompt, { event: "Notification", active: false }, { event: "Stop", active: false }];
    expect(kindsFor(hooks)).toEqual(["finished", "finished"]);
  });
});

// The hooks Claude Code 2.1.345 sent for one turn that started a background shell and a background
// agent and ended at once (plans/feat-3977-background-work.md): its Stop listed both, the agent's
// tool calls came after it, and each completion started a turn of its own (#3977).
describe("a turn that leaves background work running (#3977)", () => {
  const sub: TurnFacts = { subagent: true };
  const firstTurn = (active: boolean): Hook[] => [
    { event: "UserPromptSubmit", active },
    { event: "PreToolUse", active },
    { event: "PostToolUse", active },
    { event: "Stop", active, turn: { backgroundTasks: 2 } },
    { event: "PreToolUse", active, turn: sub },
    { event: "PostToolUse", active, turn: sub },
  ];
  const agentReports = (active: boolean): Hook[] => [
    { event: "UserPromptSubmit", active },
    { event: "Stop", active, turn: { backgroundTasks: 1 } },
  ];
  const shellReports = (active: boolean): Hook[] => [
    { event: "UserPromptSubmit", active },
    { event: "Stop", active, turn: { backgroundTasks: 0 } },
  ];

  it.each([false, true])("beeps once, when the last background task has reported (active: %s)", (active) => {
    expect(kindsFor(firstTurn(active))).toEqual([]);
    expect(kindsFor([...firstTurn(active), ...agentReports(active)])).toEqual([]);
    expect(kindsFor([...firstTurn(active), ...agentReports(active), ...shellReports(active)])).toEqual(["finished"]);
  });

  it("reads working while the work runs, and done once it has all reported", () => {
    expect(statusAfter(firstTurn(false))).toBe("working");
    expect(statusAfter([...firstTurn(false), ...agentReports(false)])).toBe("working");
    expect(statusAfter([...firstTurn(false), ...agentReports(false), ...shellReports(false)])).toBe("done");
  });

  it("does not let a subagent's tool calls set the main turn working", () => {
    const state = { activity: {} as Activity };
    firstTurn(false).forEach((h) => publish(state, h.event, h.active, h.type, h.turn));
    expect(state.activity).toMatchObject({ working: false, background: 2 });
    expect(state.activity.waiting ?? false).toBe(false);
  });

  // An older Claude Code, or another agent: no list, so the Stop finishes the turn as it always has.
  it("finishes as before when the Stop carries no list", () => {
    expect(
      kindsFor([
        { event: "UserPromptSubmit", active: false },
        { event: "Stop", active: false, turn: {} },
      ]),
    ).toEqual(["finished"]);
  });
});
