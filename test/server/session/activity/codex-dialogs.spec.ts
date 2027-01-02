// @vitest-environment node
// Codex reports an approval through a hook at once and its turns through a rollout read later (#4225).
import { appendFileSync, promises as fs, readFileSync, writeFileSync } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome";
import { makeTempDir } from "../../../support/tempDir";

const home = takeScratchHome("codex-dialogs-");
const { activity, activityStateHydrated, lastHookEvent } = await import("../../../../server/session/registry.js");
await activityStateHydrated;
const { noteDialogHook, openDialogsOf } = await import("../../../../server/session/activity/dialog-record.js");
const { noteRestoredWorking, noteTurnHeard, restoredWorkingAt } = await import("../../../../server/session/activity/restored-working.js");
const { applyBoundary, readRolloutOf, trackCodexActivity } = await import("../../../../server/session/activity/codex-activity-track.js");
const { noteFinishedTurn } = await import("../../../../server/session/activity/finished-while-down.js");
const { createSessionLifecycle } = await import("../../../../server/session/lifecycle.js");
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

let life = { isOver: false };
let hooksComeHere = true;
let others = vi.fn();
const track = (file: string, startAtEnd: boolean, isMine = () => true) => {
  const own = life;
  const isAlive = (): boolean => !own.isOver && isMine();
  const setWorking = vi.fn();
  const nothing = vi.fn();
  others = nothing;
  const flags = { setWorking, setWaiting: nothing, raiseDialog: nothing, setBackground: nothing, publishPromptSubmitted: nothing };
  trackCodexActivity(
    ID,
    file,
    { startAtEnd, restoreOpenTurn: startAtEnd },
    { ...flags, isActive: () => false, uiPort: "1", isAlive, hooksComeHere: () => hooksComeHere },
  );
  return setWorking;
};
const rollout = (...rows: string[]): string => {
  const file = path.join(makeTempDir("mt-codex-dialogs-"), "rollout.jsonl");
  writeFileSync(file, rows.join(""));
  return file;
};

beforeEach(() => {
  life = { isOver: false };
  hooksComeHere = true;
  noteDialogHook(ID, { event: "Notification", notificationType: "permission_prompt", toolName: "Bash", at: APPROVAL_AT });
});
afterEach(() => {
  life.isOver = true;
  noteTurnHeard(ID);
  lastHookEvent.delete(ID);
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

  it.each([
    ["with its time", row("task_complete", "20")],
    ["with no time", `${JSON.stringify({ type: "event_msg", payload: { type: "task_complete", turn_id: "t1" } })}\n`],
  ])("that was answered while its watcher was lost is off the newest hook too, by an end %s", async (_name, end) => {
    lastHookEvent.set(ID, "Notification");
    track(rollout(row("task_started", "05"), end), true);
    await vi.waitFor(() => expect(openDialogsOf(ID)).toEqual([]), { timeout: 5000 });
    await vi.waitFor(() => expect(lastHookEvent.get(ID)).toBe("EndedWhileDown"), { timeout: 5000 });
  });

  it.each([
    [
      "something is asked still",
      () => noteDialogHook(ID, { event: "Notification", notificationType: "permission_prompt", toolName: "Bash", at: APPROVAL_AT + 60_000 }),
    ],
    ["nothing was asked", () => void activity.delete(ID)],
  ])("leaves the newest hook alone where %s", async (_name, arrange) => {
    lastHookEvent.set(ID, "Notification");
    arrange();
    track(rollout(row("task_started", "05"), row("task_complete", "20")), true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(lastHookEvent.get(ID)).toBe("Notification");
  });

  it("is over with that turn when another server hears the session, whose working is that server's to correct", async () => {
    hooksComeHere = false;
    activity.set(ID, { ...activity.get(ID), working: true });
    noteRestoredWorking([{ id: ID, working: true, at: APPROVAL_AT }]);
    const setWorking = track(rollout(row("task_started", "05"), row("task_complete", "20")), true);
    await vi.waitFor(() => expect(openDialogsOf(ID)).toEqual([]), { timeout: 5000 });
    expect(setWorking).not.toHaveBeenCalled();
  });

  it("is over with a turn whose end has no time, when it was asked before this server started", async () => {
    const end = `${JSON.stringify({ type: "event_msg", payload: { type: "task_complete", turn_id: "t1" } })}\n`;
    track(rollout(row("task_started", "05"), end), true);
    await vi.waitFor(() => expect(openDialogsOf(ID)).toEqual([]), { timeout: 5000 });
  });

  // The next turn's approval can come before the file is read, or while it is.
  it.each([
    ["before", 0],
    ["while", 1],
  ])("is not taken for one of a turn whose end has no time, when it is asked %s the rollout is read", async (_when, askedAtCheck) => {
    activity.delete(ID);
    const end = `${JSON.stringify({ type: "event_msg", payload: { type: "task_complete", turn_id: "t1" } })}\n`;
    let checks = 0;
    const ask = (): void => {
      lastHookEvent.set(ID, "Notification");
      noteDialogHook(ID, { event: "Notification", notificationType: "permission_prompt", toolName: "Bash", at: Date.now() });
    };
    if (askedAtCheck === 0) ask();
    track(rollout(row("task_started", "05"), end), true, () => {
      checks += 1;
      if (checks === askedAtCheck) ask();
      return true;
    });
    await vi.waitFor(() => expect(checks).toBeGreaterThan(0), { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(openDialogsOf(ID)).toHaveLength(1);
    expect(lastHookEvent.get(ID)).toBe("Notification");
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

  // Seen through the real setters: what the cell shows is the row's label, not the record of dialogs.
  it("is still what the session is stopped on when the start of its turn is read after it, once a turn before was found over", () => {
    const { setWorking, setWaiting, raiseDialog, setBackground } = createSessionLifecycle({
      publish: () => undefined,
      forgetTitle: () => undefined,
      sessionActivityPublisher: { publish: () => undefined, forget: () => undefined },
      workPhaseOf: () => null,
      forgetWorkPhase: () => undefined,
      forgetTerminalSize: () => undefined,
      forgetPaneMode: () => undefined,
    });
    const deps = {
      setWorking,
      setWaiting,
      raiseDialog,
      setBackground,
      publishPromptSubmitted: () => undefined,
      isActive: () => false,
      uiPort: "1",
      isAlive: () => true,
      hooksComeHere: () => true,
    };
    const approval = openDialogsOf(ID);
    activity.set(ID, { working: true, at: APPROVAL_AT - 9000 });
    noteRestoredWorking([{ id: ID, working: true, at: APPROVAL_AT - 9000 }]);
    noteFinishedTurn(ID, APPROVAL_AT - 8000, deps);
    expect(activity.get(ID)).toMatchObject({ working: false });
    activity.set(ID, { ...activity.get(ID), dialogs: approval });
    raiseDialog(ID);
    applyBoundary(ID, "started", deps, APPROVAL_AT - 1000);
    expect(activity.get(ID)).toMatchObject({ working: true, waiting: true, event: "Notification" });
    // The newest hook is the start, as it is on record: an approval that was answered meanwhile reports nothing.
    expect(lastHookEvent.get(ID)).toBe("UserPromptSubmit");
    noteDialogHook(ID, { event: "PermissionRequest", toolName: "Bash", agentId: "sub", at: APPROVAL_AT });
    applyBoundary(ID, "completed", { ...deps, isActive: () => true }, APPROVAL_AT + 1000);
    // Its end is reported as an end, whatever is still open.
    expect(lastHookEvent.get(ID)).toBe("Stop");
    noteDialogHook(ID, { event: "UserPromptSubmit", at: APPROVAL_AT + 1500 });
    applyBoundary(ID, "started", deps, APPROVAL_AT + 2000);
    expect(activity.get(ID)).toMatchObject({ working: true, event: "UserPromptSubmit" });
  });

  it("is not what a row goes on showing when the start read after it is of a later turn", async () => {
    activity.set(ID, { ...activity.get(ID), working: false, waiting: true, event: "Notification" });
    const setWorking = track(rollout(row("task_started", "05"), row("task_complete", "20"), row("task_started", "30")), true);
    await vi.waitFor(() => expect(setWorking).toHaveBeenCalled(), { timeout: 5000 });
    expect(openDialogsOf(ID)).toEqual([]);
    expect(setWorking.mock.calls).toEqual([[ID, true, "UserPromptSubmit"]]);
  });

  it("does not label a row that no longer shows the approval, which was seen or answered meanwhile", async () => {
    activity.set(ID, { ...activity.get(ID), waiting: false, event: "Notification" });
    const setWorking = track(rollout(row("task_started", "05")), true);
    await vi.waitFor(() => expect(setWorking).toHaveBeenCalled(), { timeout: 5000 });
    expect(setWorking.mock.calls).toEqual([[ID, true, "UserPromptSubmit"]]);
    expect(lastHookEvent.get(ID)).toBe("UserPromptSubmit");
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

describe("the bytes of a rollout", () => {
  const short = async (upTo: number) => {
    const file = rollout(row("task_started", "05"), row("task_complete", "10"), row("task_started", "15"));
    const whole = readFileSync(file, "utf8");
    const probe = await fs.open(file, "r");
    const proto = Object.getPrototypeOf(probe) as FileHandle;
    await probe.close();
    const read = proto.read as (...of: unknown[]) => Promise<{ bytesRead: number }>;
    const spy = vi.spyOn(proto, "read").mockImplementation(function (this: unknown, ...of: unknown[]) {
      const [buffer, offset, length, position] = of as [Buffer, number, number, number];
      return read.call(this, buffer, offset, Math.min(length, upTo), position) as never;
    });
    return { file, whole, spy };
  };

  it("are read to the end when a read brings only some, up to a line's end too", async () => {
    const { file, whole, spy } = await short(Buffer.byteLength(row("task_started", "05") + row("task_complete", "10")));
    expect(await readRolloutOf(file)((readSlice) => readSlice(0, Buffer.byteLength(whole)))).toBe(whole);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it("are not told when the file does not hold all of them", async () => {
    const file = rollout(row("task_started", "05"), row("task_complete", "10"));
    expect(await readRolloutOf(file)((readSlice) => readSlice(0, 100_000))).toBeNull();
  });
});
