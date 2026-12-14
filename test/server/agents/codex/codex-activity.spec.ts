// @vitest-environment node
import { describe, it, expect } from "vitest";
import { nextReadRange, takeCompleteLines, turnBoundaries, boundaryOutcome, HOOK_EVENT_FOR } from "../../../../server/agents/codex/codex-activity.js";

const line = (o: unknown) => JSON.stringify(o);
const started = (turnId = "t1") => line({ type: "event_msg", payload: { type: "task_started", turn_id: turnId } });
const complete = (turnId = "t1") => line({ type: "event_msg", payload: { type: "task_complete", turn_id: turnId, last_agent_message: "done" } });
const aborted = (turnId = "t1") => line({ type: "event_msg", payload: { type: "turn_aborted", turn_id: turnId, reason: "interrupted" } });
const agentMessage = () => line({ type: "event_msg", payload: { type: "agent_message", message: "thinking" } });
// A turn_context row carries a turn_id but no payload.type — the shape most likely to be
// misread as a boundary.
const turnContext = (turnId = "t1") => line({ type: "turn_context", payload: { turn_id: turnId, cwd: "/w" } });

describe("nextReadRange", () => {
  it("reads the appended bytes when the file grew", () => {
    expect(nextReadRange(100, 250)).toEqual({ from: 100, to: 250 });
  });

  it("reads nothing when the file is unchanged", () => {
    expect(nextReadRange(100, 100)).toBeNull();
  });

  it("starts over when the file shrank, rather than slicing from a stale offset", () => {
    expect(nextReadRange(100, 40)).toEqual({ from: 0, to: 40 });
  });

  it("handles the first read of a file that already has content", () => {
    expect(nextReadRange(0, 80)).toEqual({ from: 0, to: 80 });
  });

  it("reads nothing from an empty file", () => {
    expect(nextReadRange(0, 0)).toBeNull();
  });
});

describe("takeCompleteLines", () => {
  it("returns whole lines and keeps the trailing fragment", () => {
    expect(takeCompleteLines("", "a\nb\nhalf")).toEqual({ lines: ["a", "b"], pending: "half" });
  });

  it("joins a fragment carried from the previous poll", () => {
    const first = takeCompleteLines("", '{"ty');
    expect(first.lines).toEqual([]);
    expect(takeCompleteLines(first.pending, 'pe":"x"}\n').lines).toEqual(['{"type":"x"}']);
  });

  it("leaves nothing pending when the chunk ends on a newline", () => {
    expect(takeCompleteLines("", "a\nb\n")).toEqual({ lines: ["a", "b"], pending: "" });
  });

  it("drops blank lines rather than passing them on as records", () => {
    expect(takeCompleteLines("", "a\n\n\nb\n").lines).toEqual(["a", "b"]);
  });

  it("is empty for an empty chunk", () => {
    expect(takeCompleteLines("", "")).toEqual({ lines: [], pending: "" });
  });
});

describe("turnBoundaries", () => {
  it("reports a turn starting and finishing, in order", () => {
    expect(turnBoundaries([started(), agentMessage(), complete()])).toEqual(["started", "completed"]);
  });

  it("reports several turns from one poll without collapsing any", () => {
    expect(turnBoundaries([started("t1"), complete("t1"), started("t2"), complete("t2")])).toEqual(["started", "completed", "started", "completed"]);
  });

  // Regression (#742): an interrupted turn (Esc / steer) writes task_started … turn_aborted
  // with NO task_complete — verified against real ~/.codex/sessions rollouts. Without this,
  // the working flag set at task_started never clears: spinner stuck, no finished-push, and
  // the detached session is never reaped.
  it("treats turn_aborted as an ending boundary of its own (interrupted turns clear the working flag)", () => {
    expect(turnBoundaries([started(), agentMessage(), aborted()])).toEqual(["started", "aborted"]);
  });

  it("handles a normal turn followed by an interrupted one", () => {
    expect(turnBoundaries([started("t1"), complete("t1"), started("t2"), aborted("t2")])).toEqual(["started", "completed", "started", "aborted"]);
  });

  // The ends are looked up by name, so a payload type naming an Object.prototype member is no end.
  it("reads no boundary from a payload type that names an object property", () => {
    const named = (type: string) => line({ type: "event_msg", payload: { type } });
    expect(turnBoundaries([named("toString"), named("constructor"), named("__proto__"), named("hasOwnProperty")])).toEqual([]);
  });

  it("ignores rows that are not turn boundaries", () => {
    expect(turnBoundaries([agentMessage(), line({ type: "response_item", payload: { type: "message" } })])).toEqual([]);
  });

  it("does not mistake a turn_context row for a boundary", () => {
    expect(turnBoundaries([turnContext()])).toEqual([]);
  });

  it("only treats event_msg rows as boundaries, whatever their payload says", () => {
    // Guards the `doc.type === "event_msg"` check specifically: the turn_context case
    // above passes with or without it, since that row has no payload.type at all.
    const impostor = line({ type: "response_item", payload: { type: "task_complete", last_agent_message: "no" } });
    expect(turnBoundaries([impostor])).toEqual([]);
  });

  it("skips a torn line instead of throwing", () => {
    expect(turnBoundaries(['{"type":"event_msg", "payl', complete()])).toEqual(["completed"]);
  });

  it("is empty for no lines", () => {
    expect(turnBoundaries([])).toEqual([]);
  });
});

describe("HOOK_EVENT_FOR", () => {
  it("routes codex boundaries through claude's effect table, so the rules live in one place", () => {
    expect(HOOK_EVENT_FOR.started).toBe("UserPromptSubmit");
    expect(HOOK_EVENT_FOR.completed).toBe("Stop");
    expect(HOOK_EVENT_FOR.aborted).toBe("Stop");
  });
});

describe("boundaryOutcome", () => {
  it("notifies the phone when a turn finishes, exactly as claude's Stop does", () => {
    // The regression this guards: setting the flags but never reaching the push path, so
    // a finished codex turn left the phone silent while a claude one notified.
    const { effects, push } = boundaryOutcome("completed", false);
    expect(push).toBe("finished");
    expect(effects).toEqual([
      { kind: "waiting", value: true },
      { kind: "working", value: false },
    ]);
  });

  // An interrupted turn ends like a finished one for the flags and the phone; only a scheduled
  // run's outcome reads the difference.
  it("ends an interrupted turn exactly as a finished one", () => {
    expect(boundaryOutcome("aborted", false)).toEqual(boundaryOutcome("completed", false));
    expect(boundaryOutcome("aborted", true)).toEqual(boundaryOutcome("completed", true));
  });

  it("does not notify when a turn merely starts", () => {
    const { effects, push } = boundaryOutcome("started", false);
    expect(push).toBeNull();
    expect(effects).toEqual([{ kind: "working", value: true }]);
  });

  it("suppresses the attention flag for the pane the user is looking at", () => {
    const { effects, push } = boundaryOutcome("completed", true);
    expect(effects).toEqual([{ kind: "working", value: false }]);
    // The phone is elsewhere, so it is told regardless of what is on screen here.
    expect(push).toBe("finished");
  });
});
