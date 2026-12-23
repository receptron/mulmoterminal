// Reading turn boundaries out of a codex rollout as it is appended to. The rollout, not a
// hook, is the source for these because it needs no trust: codex's hooks (0.156+) run only
// after the user approves them, and the one we register — codex-hook.ts — reports the
// approval dialog alone, so declining it costs the blocked signal and nothing else.
//
// Everything here is pure: the tailing itself lives in session/activity/codex-activity-watch.ts.

import { isRecord } from "../../../common/isRecord.js";
import { activityHookEffects, pushKindFor, type ActivityEffect } from "../../session/activity/activity-hook.js";
import type { PushKind } from "../../../common/pushKinds.js";

// `aborted` is a turn that ENDED by interruption: for the flags it is `completed`, and only the
// outcome of a scheduled run reads the difference (a finished turn carries no error field to read).
export type CodexTurnBoundary = "started" | "completed" | "aborted";

export interface TimedTurnBoundary {
  boundary: CodexTurnBoundary;
  /** When codex wrote it, or null when its row carries no readable time. */
  atMs: number | null;
}

// codex boundaries are routed through the SAME effect table as claude's hooks, so what a
// turn boundary does to the working / attention flags is defined once rather than per
// agent. The rollout records nothing while an approval dialog is up, so there is no
// Notification here: that arrives through the PermissionRequest hook (codex-hook.ts).
export const HOOK_EVENT_FOR: Record<CodexTurnBoundary, string> = {
  started: "UserPromptSubmit",
  completed: "Stop",
  aborted: "Stop",
};

// Where to read next, or null when there is nothing new. A file SMALLER than the offset
// restarted underneath us (truncated, or the id was reused): reading from the stale
// offset would slice mid-record, so the read starts over from the beginning.
export function nextReadRange(offset: number, size: number): { from: number; to: number } | null {
  if (size < offset) return { from: 0, to: size };
  return size > offset ? { from: offset, to: size } : null;
}

// A poll can land mid-record, so the trailing fragment is carried to the next tick rather
// than parsed as a line. Text ending in a newline leaves nothing pending.
export function takeCompleteLines(pending: string, chunk: string): { lines: string[]; pending: string } {
  const parts = (pending + chunk).split("\n");
  return { lines: parts.slice(0, -1).filter((line) => line.trim()), pending: parts[parts.length - 1] ?? "" };
}

// The `event_msg` payload type of a line, or null for anything else. A `turn_context` row
// carries a turn_id but no payload.type, so matching on the payload alone would misread it.
function eventOf(line: string): { type: string; atMs: number | null } | null {
  try {
    const doc: unknown = JSON.parse(line);
    if (!isRecord(doc) || doc.type !== "event_msg" || !isRecord(doc.payload)) return null;
    const atMs = typeof doc.timestamp === "string" ? Date.parse(doc.timestamp) : Number.NaN;
    return typeof doc.payload.type === "string" ? { type: doc.payload.type, atMs: Number.isNaN(atMs) ? null : atMs } : null;
  } catch {
    return null; // a row that isn't JSON — codex writes none, but a torn file could
  }
}

// The event_msg payload types that END a turn. `task_complete` is the normal finish;
// `turn_aborted` is what an INTERRUPTED turn writes (Esc / steer) — verified against real
// rollouts, where an aborted turn logs task_started … turn_aborted with NO task_complete.
// An "error" turn still gets task_complete, so only interrupts rely on turn_aborted. Miss
// it and the working flag set at task_started never clears: the spinner spins forever, no
// "finished" push fires, and reapDecisionFor keeps the detached session alive.
const TURN_END_BOUNDARY: ReadonlyMap<string, CodexTurnBoundary> = new Map([
  ["task_complete", "completed"],
  ["turn_aborted", "aborted"],
]);

// The turn boundaries in these lines, oldest first. A turn that both starts and finishes
// within one poll yields both, in order, so no transition is collapsed away.
export function timedTurnBoundaries(lines: string[]): TimedTurnBoundary[] {
  return lines.flatMap((line) => {
    const event = eventOf(line);
    if (event === null) return [];
    const boundary = event.type === "task_started" ? "started" : TURN_END_BOUNDARY.get(event.type);
    return boundary === undefined ? [] : [{ boundary, atMs: event.atMs }];
  });
}

export const turnBoundaries = (lines: string[]): CodexTurnBoundary[] => timedTurnBoundaries(lines).map(({ boundary }) => boundary);

// What a boundary does: the flag changes, and whether the phone should hear about it.
// Both come from claude's tables so the two agents cannot drift apart — a codex turn that
// finishes has to notify exactly as a claude Stop does, or half the grid stays silent.
export interface BoundaryOutcome {
  effects: ActivityEffect[];
  push: PushKind | null;
}

export function boundaryOutcome(boundary: CodexTurnBoundary, active: boolean): BoundaryOutcome {
  const event = HOOK_EVENT_FOR[boundary];
  return { effects: activityHookEffects(event, active), push: pushKindFor(event) };
}
