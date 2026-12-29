// @vitest-environment node
// A Claude turn that ended while no server listened (#4230): what the transcript says corrects the restored record.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome";

vi.mock("../../../../server/session/activity/task-push.js", () => ({ notifyTaskFinished: vi.fn(async () => undefined) }));
const home = takeScratchHome("finished-while-down-");
const { activity, activityStateHydrated } = await import("../../../../server/session/registry.js");
await activityStateHydrated;
const { claudeTranscriptFile } = await import("../../../../server/session/session-home.js");
const { noteRestoredWorking, noteTurnHeard } = await import("../../../../server/session/activity/restored-working.js");
const { noteFinishedTurn, settleFinishedClaudeTurn } = await import("../../../../server/session/activity/finished-while-down.js");
const { notifyTaskFinished } = await import("../../../../server/session/activity/task-push.js");
const { registerClaudeCompletionHook, unregisterCompletionHook } = await import("../../../../server/session/activity/completion-hooks.js");
const { forgetClearedTranscript, markTranscriptCleared } = await import("../../../../server/session/transcript/cleared-transcripts.js");
const { whenSessionStatePersisted } = await import("../../../../server/session/reaping/persist-drain.js");
afterAll(async () => {
  await whenSessionStatePersisted();
  home.release();
});

const ID = "11111111-2222-4333-8444-555555555557";
const CWD = path.join(home.path, "project");
const END = Date.parse("2026-01-01T00:00:20.000Z");
const timestamp = new Date(END).toISOString();
const prompt = { type: "user", message: { role: "user", content: "go" }, timestamp };
const end = (rest: object = {}) => ({ type: "system", subtype: "turn_duration", timestamp, ...rest });

const calls: unknown[][] = [];
let hooksComeHere = true;
const isIn = vi.fn<(conversation: string) => Promise<boolean>>();
const deps = {
  setWorking: (...of: unknown[]) => void calls.push(["working", ...of]),
  setWaiting: (...of: unknown[]) => void calls.push(["waiting", ...of]),
  // As the real one does, it moves the record's time on and puts its own label there.
  setBackground: (id: string, count: number, event?: string, unawaited = 0) => {
    calls.push(["background", id, count, event]);
    activity.set(id, { ...activity.get(id), background: count, unawaited, event: event ?? null, at: END + 60_000 });
  },
};
mkdirSync(path.dirname(claudeTranscriptFile(CWD, ID)), { recursive: true });
const attached = { hooksComeHere: () => hooksComeHere, isIn };
const settle = async (
  records: object[],
  restored: { working: boolean; at?: number; [rest: string]: unknown } = { working: true, at: END - 1000 },
  since: () => void = () => {},
) => {
  const file = claudeTranscriptFile(CWD, ID);
  writeFileSync(file, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
  activity.set(ID, restored);
  noteRestoredWorking([{ id: ID, working: restored.working, at: restored.at }]);
  since();
  await settleFinishedClaudeTurn(ID, CWD, deps, attached);
  return calls;
};
const OVER = ["working", ID, false, "EndedWhileDown"];

beforeEach(() => {
  calls.length = 0;
  hooksComeHere = true;
  isIn.mockReset().mockResolvedValue(true);
});
afterEach(() => {
  activity.delete(ID);
  noteTurnHeard(ID);
  vi.restoreAllMocks();
});

it("is no longer working, and its dialog is over", async () => {
  const question = { kind: "question", at: END - 500, toolUseId: "q" };
  expect(await settle([prompt, end()], { working: true, at: END - 1000, dialogs: [question] })).toEqual([OVER]);
  expect(activity.get(ID)?.dialogs).toBeUndefined();
});

it("reports that end to nobody: not to the phone, nor to a run that waits for its outcome", async () => {
  const hook = vi.fn();
  registerClaudeCompletionHook(ID, hook);
  expect(await settle([prompt, end()])).toEqual([OVER]);
  await new Promise((resolve) => setImmediate(resolve));
  unregisterCompletionHook(ID);
  expect(hook).not.toHaveBeenCalled();
  expect(notifyTaskFinished).not.toHaveBeenCalled();
});

it("is given the agents it left running first, since an idle session with none can be ended", async () => {
  expect(await settle([prompt, end({ pendingBackgroundAgentCount: 2 })])).toEqual([["background", ID, 2, "EndedWhileDown"], OVER]);
});

it("keeps a count that is known already", async () => {
  expect(await settle([end({ pendingBackgroundAgentCount: 1 })], { working: true, at: END - 1000, background: 3 })).toEqual([OVER]);
});

it("keeps what is known to run on with nobody waiting, which the transcript does not tell of (#4386)", async () => {
  await settle([end({ pendingBackgroundAgentCount: 1 })], { working: true, at: END - 1000, background: 0, unawaited: 2 });
  expect(activity.get(ID)).toMatchObject({ background: 1, unawaited: 2 });
});

it.each([
  ["its turn goes on", [end(), prompt], undefined],
  ["the flag was set after that end", [end()], { working: true, at: END + 1 }],
  ["it was not working", [end({ pendingBackgroundAgentCount: 1 })], { working: false, at: END - 1000 }],
  ["nothing was written", [], undefined],
])("is left as it is when %s", async (_name, records, restored) => {
  expect(await settle(records, restored)).toEqual([]);
});

it("is left as it is when its hooks go to another server", async () => {
  hooksComeHere = false;
  expect(await settle([end()])).toEqual([]);
});

it("is left as it is, its count too, when something was asked after that end", async () => {
  const dialogs = [{ kind: "permission", at: END + 1 }];
  expect(await settle([end({ pendingBackgroundAgentCount: 1 })], { working: true, at: END - 1000, dialogs })).toEqual([]);
  expect(activity.get(ID)?.dialogs).toEqual(dialogs);
});

it.each([
  ["goes on", [end(), prompt], []],
  ["is over", [end()], [OVER]],
])("goes by the conversation the user moved on to, which %s", async (_what, records, expected) => {
  const next = "11111111-2222-4333-8444-555555555558";
  writeFileSync(claudeTranscriptFile(CWD, next), records.map((record) => `${JSON.stringify(record)}\n`).join(""));
  await markTranscriptCleared(ID, CWD, next);
  const left = expected.length === 0 ? [prompt, end()] : [end(), prompt];
  expect(await settle(left)).toEqual(expected);
  await forgetClearedTranscript(ID);
});

it.each([
  ["it says that it is in another conversation", async () => false],
  ["it moved on while it was asked", async () => (await markTranscriptCleared(ID, CWD, "11111111-2222-4333-8444-555555555559"), true)],
  ["it was heard while it was asked", async () => (noteTurnHeard(ID), true)],
])("is left as it is when %s", async (_what, says) => {
  isIn.mockImplementation(says);
  expect(await settle([end()])).toEqual([]);
  await forgetClearedTranscript(ID);
});

const PERMISSION = { kind: "permission", at: END - 500 };
it.each([
  ["what it had asked is over", { waiting: true, event: "Notification", dialogs: [PERMISSION] }, [["waiting", ID, false, "EndedWhileDown"], OVER]],
  ["a turn before it is unread", { waiting: true, event: "UserPromptSubmit" }, [OVER]],
])("is waiting for the user no longer when %s, and only then", async (_what, restored, expected) => {
  expect(await settle([end()], { working: true, at: END - 1000, ...restored })).toEqual(expected);
});

it("is waiting for the user no longer when what it had asked is over, though agents run on", async () => {
  const restored = { working: true, at: END - 1000, waiting: true, event: "Notification", dialogs: [PERMISSION] };
  expect(await settle([end({ pendingBackgroundAgentCount: 2 })], restored)).toEqual([
    ["waiting", ID, false, "EndedWhileDown"],
    ["background", ID, 2, "EndedWhileDown"],
    OVER,
  ]);
});

it.each([
  ["alone", []],
  ["beside one of its own", [PERMISSION]],
])("still waits for the user on what a subagent asked, %s", async (_beside, own) => {
  const asked = { ...PERMISSION, agentId: "sub" };
  const restored = { working: true, at: END - 1000, waiting: true, event: "Notification", dialogs: [...own, asked] };
  expect(await settle([end({ pendingBackgroundAgentCount: 1 })], restored)).toEqual([]);
  expect(activity.get(ID)).toMatchObject({ waiting: true, event: "Notification", dialogs: [asked] });
});

it("goes on, for any agent, when something was asked after that end", () => {
  activity.set(ID, { working: true, waiting: true, event: "Notification", dialogs: [{ kind: "permission", at: END + 1 }] });
  noteRestoredWorking([{ id: ID, working: true, at: END - 1000 }]);
  noteFinishedTurn(ID, END, deps);
  expect(calls).toEqual([]);
});

it("is left to its hooks once one was heard", async () => {
  expect(await settle([end()], undefined, () => noteTurnHeard(ID))).toEqual([]);
});

it("is corrected though something else about it changed since, which is what the record's own time says", async () => {
  expect(await settle([end()], undefined, () => activity.set(ID, { working: true, waiting: false, at: END + 60_000 }))).toEqual([OVER]);
});

it("is corrected when the file kept no time", async () => {
  expect(await settle([end()], { working: true })).toEqual([OVER]);
});

it("is left as it is when the last thing written was cut short: a turn may have begun after that end", async () => {
  const whole = `${JSON.stringify(end())}\n`;
  const file = claudeTranscriptFile(CWD, ID);
  expect(await settle([end()], undefined, () => writeFileSync(file, `${whole}{"type":"user","mess`))).toEqual([]);
});

it("is left as it is when it has no transcript", async () => {
  activity.set(ID, { working: true, at: END - 1000 });
  noteRestoredWorking([{ id: ID, working: true, at: END - 1000 }]);
  await settleFinishedClaudeTurn(ID, path.join(home.path, "elsewhere"), deps, attached);
  expect(calls).toEqual([]);
});
