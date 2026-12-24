// @vitest-environment node
// Codex reports an approval through a hook at once and its turns through a rollout read later (#4225).
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome";
import { makeTempDir } from "../../../support/tempDir";

const home = takeScratchHome("codex-dialogs-");
const { activity, activityStateHydrated } = await import("../../../../server/session/registry.js");
await activityStateHydrated;
const { noteDialogHook, openDialogsOf } = await import("../../../../server/session/activity/dialog-record.js");
const { noteRestoredWorking, noteTurnHeard, restoredWorkingAt } = await import("../../../../server/session/activity/restored-working.js");
const { trackCodexActivity } = await import("../../../../server/session/activity/codex-activity-track.js");
const { whenSessionStatePersisted } = await import("../../../../server/session/reaping/persist-drain.js");
afterAll(async () => {
  await whenSessionStatePersisted();
  home.release();
});

const ID = "11111111-2222-4333-8444-555555555556";
const APPROVAL_AT = Date.parse("2026-01-01T00:00:10.000Z");
const row = (type: string, second: string): string => {
  const timestamp = `2026-01-01T00:00:${second}.000Z`;
  return `${JSON.stringify({ timestamp, type: "event_msg", payload: { type, turn_id: "t1" } })}\n`;
};

let alive = true;
let others = vi.fn();
const track = (file: string, startAtEnd: boolean, isAlive = () => alive) => {
  const setWorking = vi.fn();
  const nothing = vi.fn();
  others = nothing;
  const flags = { setWorking, setWaiting: nothing, raiseDialog: nothing, setBackground: nothing, publishPromptSubmitted: nothing };
  trackCodexActivity(ID, file, { startAtEnd, restoreOpenTurn: startAtEnd }, { ...flags, isActive: () => false, uiPort: "1", isAlive });
  return setWorking;
};
const rollout = (...rows: string[]): string => {
  const file = path.join(makeTempDir("mt-codex-dialogs-"), "rollout.jsonl");
  writeFileSync(file, rows.join(""));
  return file;
};

beforeEach(() => {
  alive = true;
  noteDialogHook(ID, { event: "Notification", notificationType: "permission_prompt", toolName: "Bash", at: APPROVAL_AT });
});
afterEach(() => {
  alive = false;
  noteTurnHeard(ID);
  activity.delete(ID);
});

describe("a codex approval", () => {
  it.each([
    ["read for the first time", false],
    ["read again on reattach", true],
  ])("outlives the start of its own turn, %s, and ends with the turn", async (_name, startAtEnd) => {
    const file = rollout(row("task_started", "05"));
    const setWorking = track(file, startAtEnd);
    await vi.waitFor(() => expect(setWorking).toHaveBeenCalled(), { timeout: 5000 });
    expect(openDialogsOf(ID)).toHaveLength(1);
    appendFileSync(file, row("task_complete", "20"));
    await vi.waitFor(() => expect(openDialogsOf(ID)).toEqual([]), { timeout: 5000 });
  });

  it("is over when its turn ended before the rollout was read again, with no turn reported", async () => {
    const setWorking = track(rollout(row("task_started", "05"), row("turn_aborted", "20")), true);
    await vi.waitFor(() => expect(openDialogsOf(ID)).toEqual([]), { timeout: 5000 });
    expect(setWorking).not.toHaveBeenCalled();
  });

  it.each([
    ["ends the working a restart restored", "turn_aborted", 15, [[ID, false, "EndedWhileDown"]]],
    ["ends it for a turn that finished too", "task_complete", 15, [[ID, false, "EndedWhileDown"]]],
    ["leaves one set since that end", "task_complete", 25, []],
  ])("%s", async (_name, end, setAtSecond, calls) => {
    const at = Date.parse(`2026-01-01T00:00:${String(setAtSecond)}.000Z`);
    activity.set(ID, { ...activity.get(ID), working: true, at: Date.now() });
    noteRestoredWorking([{ id: ID, working: true, at }]);
    const setWorking = track(rollout(row("task_started", "05"), row(end, "20")), true);
    await vi.waitFor(() => expect(openDialogsOf(ID)).toEqual([]), { timeout: 5000 });
    expect(setWorking.mock.calls).toEqual(calls);
    // It is told as history: no unread mark, no prompt, no background count.
    expect(others).not.toHaveBeenCalled();
  });

  it("is left to the watcher of the process attached meanwhile", async () => {
    let checks = 0;
    track(rollout(row("task_started", "05"), row("task_complete", "20")), true, () => {
      checks += 1;
      return checks === 1;
    });
    await vi.waitFor(() => expect(checks).toBeGreaterThan(1), { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(openDialogsOf(ID)).toHaveLength(1);
  });

  it("keeps the working and the approval when it was asked after that end", async () => {
    activity.set(ID, { ...activity.get(ID), working: true });
    noteRestoredWorking([{ id: ID, working: true, at: APPROVAL_AT - 8000 }]);
    const file = rollout(row("task_started", "03"), row("task_complete", "05"));
    const setWorking = track(file, true);
    appendFileSync(file, row("task_started", "08"));
    await vi.waitFor(() => expect(setWorking).toHaveBeenCalled(), { timeout: 5000 });
    expect(setWorking.mock.calls.map(([, working]) => working)).toEqual([true]);
    expect(openDialogsOf(ID)).toHaveLength(1);
  });

  it("leaves a restored working alone when nothing says when the turn ended", async () => {
    activity.set(ID, { ...activity.get(ID), working: true, at: APPROVAL_AT });
    noteRestoredWorking([{ id: ID, working: true, at: APPROVAL_AT }]);
    const untimed = `${JSON.stringify({ type: "event_msg", payload: { type: "task_complete", turn_id: "t1" } })}\n`;
    const setWorking = track(rollout(row("task_started", "05"), untimed), true);
    await vi.waitFor(() => expect(openDialogsOf(ID)).toEqual([]), { timeout: 5000 });
    expect(setWorking).not.toHaveBeenCalled();
  });

  it("takes a turn it reports as heard, so that an older end cannot clear it", async () => {
    noteRestoredWorking([{ id: ID, working: true, at: APPROVAL_AT }]);
    const setWorking = track(rollout(row("task_started", "05")), true);
    await vi.waitFor(() => expect(setWorking).toHaveBeenCalled(), { timeout: 5000 });
    expect(restoredWorkingAt(ID)).toBeNull();
  });
});
