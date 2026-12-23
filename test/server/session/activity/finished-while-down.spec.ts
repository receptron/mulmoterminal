// @vitest-environment node
// A Claude turn that ended while no server listened (#4230): what the transcript says corrects the restored record.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome";

const home = takeScratchHome("finished-while-down-");
const { activity, activityStateHydrated } = await import("../../../../server/session/registry.js");
await activityStateHydrated;
const { claudeTranscriptFile } = await import("../../../../server/session/session-home.js");
const { noteRestoredWorking, noteTurnHeard } = await import("../../../../server/session/activity/restored-working.js");
const { settleFinishedClaudeTurn } = await import("../../../../server/session/activity/finished-while-down.js");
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
const deps = {
  setWorking: (...of: unknown[]) => void calls.push(["working", ...of]),
  // As the real one does, it moves the record's time on.
  setBackground: (id: string, count: number, event?: string) => {
    calls.push(["background", id, count, event]);
    activity.set(id, { ...activity.get(id), background: count, at: END + 60_000 });
  },
};
const settle = (
  records: object[],
  restored: { working: boolean; at?: number; [rest: string]: unknown } = { working: true, at: END - 1000 },
  since: () => void = () => {},
) => {
  const file = claudeTranscriptFile(CWD, ID);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
  activity.set(ID, restored);
  noteRestoredWorking([{ id: ID, working: restored.working, at: restored.at }]);
  since();
  settleFinishedClaudeTurn(ID, CWD, deps, () => hooksComeHere);
  return calls;
};
const OVER = ["working", ID, false, "EndedWhileDown"];

beforeEach(() => {
  calls.length = 0;
  hooksComeHere = true;
});
afterEach(() => {
  activity.delete(ID);
  noteTurnHeard(ID);
  vi.restoreAllMocks();
});

it("is no longer working, and its dialog is over", () => {
  const question = { kind: "question", at: END - 500, toolUseId: "q" };
  expect(settle([prompt, end()], { working: true, at: END - 1000, dialogs: [question] })).toEqual([OVER]);
  expect(activity.get(ID)?.dialogs).toBeUndefined();
});

it("is given the agents it left running first, since an idle session with none can be ended", () => {
  expect(settle([prompt, end({ pendingBackgroundAgentCount: 2 })])).toEqual([["background", ID, 2, "EndedWhileDown"], OVER]);
});

it("keeps a count that is known already", () => {
  expect(settle([end({ pendingBackgroundAgentCount: 1 })], { working: true, at: END - 1000, background: 3 })).toEqual([OVER]);
});

it.each([
  ["its turn goes on", [end(), prompt], undefined],
  ["the flag was set after that end", [end()], { working: true, at: END + 1 }],
  ["it was not working", [end({ pendingBackgroundAgentCount: 1 })], { working: false, at: END - 1000 }],
  ["nothing was written", [], undefined],
])("is left as it is when %s", (_name, records, restored) => {
  expect(settle(records, restored)).toEqual([]);
});

it("is left as it is when its hooks go to another server", () => {
  hooksComeHere = false;
  expect(settle([end()])).toEqual([]);
});

it("is left as it is, its count too, when something was asked after that end", () => {
  const dialogs = [{ kind: "permission", at: END + 1 }];
  expect(settle([end({ pendingBackgroundAgentCount: 1 })], { working: true, at: END - 1000, dialogs })).toEqual([]);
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
  expect(settle(left)).toEqual(expected);
  await forgetClearedTranscript(ID);
});

it("is left to its hooks once one was heard", () => {
  expect(settle([end()], undefined, () => noteTurnHeard(ID))).toEqual([]);
});

it("is corrected though something else about it changed since, which is what the record's own time says", () => {
  expect(settle([end()], undefined, () => activity.set(ID, { working: true, waiting: false, at: END + 60_000 }))).toEqual([OVER]);
});

it("is corrected when the file kept no time", () => {
  expect(settle([end()], { working: true })).toEqual([OVER]);
});

it("is left as it is when the last thing written was cut short: a turn may have begun after that end", () => {
  const whole = `${JSON.stringify(end())}\n`;
  const file = claudeTranscriptFile(CWD, ID);
  expect(settle([end()], undefined, () => writeFileSync(file, `${whole}{"type":"user","mess`))).toEqual([]);
});

it("is left as it is when it has no transcript", () => {
  activity.set(ID, { working: true, at: END - 1000 });
  noteRestoredWorking([{ id: ID, working: true, at: END - 1000 }]);
  settleFinishedClaudeTurn(ID, path.join(home.path, "elsewhere"), deps, () => true);
  expect(calls).toEqual([]);
});
