// @vitest-environment node
// The wire shape of an answer, which is not the same on both transports (#182).
//
// The pane POSTs JSON and sends each question's chosen indexes as a plain `number[]`. The phone's
// command is a Firestore DOCUMENT, and Firestore cannot store an array inside an array: addDoc
// rejects a `number[][]` outright with "Nested arrays are not supported", so the whole command
// never leaves the phone. Its rows therefore arrive wrapped one map deep.
//
// Both must end up as the same indexes, and anything else must still be refused — a coerced pick
// is a keystroke aimed at a row nobody chose.
import type { WriteOutcome } from "../../../server/infra/process/write-outcome";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";

const write = vi.fn<(sessionId: string, key: string) => WriteOutcome>(() => "written");
const typing = vi.hoisted((): { others: number; generation: number; dialog: string | undefined } => ({ others: 0, generation: 0, dialog: "t1" }));
vi.mock("../../../server/session/write-to-session.js", () => ({
  writeAnswerKey: (sessionId: string, key: string) => write(sessionId, key),
  otherWriteCount: () => typing.others,
  dialogGeneration: () => typing.generation,
  watchedDialog: () => typing.dialog,
}));
// No real pane here: whether one would take the key is its own module's test.
const pane = vi.hoisted(() => ({ takesKeys: true as boolean | null }));
vi.mock("../../../server/session/permissionPane.js", () => ({ paneTakesKeys: () => pane.takesKeys }));

const { answerQuestionOnHost } = await import("../../../server/session/answerQuestionOnHost");

const { forgetAnsweredQuestion } = await import("../../../server/session/answerQuestion");
const { activity } = await import("../../../server/session/registry");
const OPEN = { dialogs: [{ kind: "question" as const, at: 1, toolUseId: "t1" }] };

const DOWN = "\x1b[B";
const ENTER = "\r";

const CALLS = (multiSelect = false) => [
  {
    toolUseId: "t1",
    toolName: "AskUserQuestion",
    status: "running",
    toolInput: {
      questions: [{ question: "Red or blue?", header: "Color", options: [{ label: "Red" }, { label: "Blue" }], multiSelect }],
    },
  },
];

// A fresh session per call: an answered dialog is claimed until it is reaped, so reusing one id
// would refuse every case after the first as "closed".
let sessions = 0;

const answer = async (picks: unknown, multiSelect = false) => {
  write.mockClear();
  sessions += 1;
  activity.set(`sess${sessions}`, OPEN);
  const result = await answerQuestionOnHost(`sess${sessions}`, "t1", picks, async () => CALLS(multiSelect));
  return { result, keys: write.mock.calls.map((call) => call[1]) };
};

describe("answerQuestionOnHost for a client whose copy may be old", () => {
  const live = (picks: unknown, text?: unknown) => answerQuestionOnHost("live", "t1", picks, async () => CALLS(), text, true);
  const refused = { ok: false, reason: "closed" };
  beforeEach(() => write.mockClear());
  afterEach(() => {
    typing.dialog = "t1";
    activity.delete("live");
    forgetAnsweredQuestion("live");
  });

  it("refuses a question this process did not see open, by picks or by words", async () => {
    expect(await live([[1]])).toEqual(refused);
    expect(await live(undefined, "neither")).toEqual(refused);
    expect(write).not.toHaveBeenCalled();
  });

  it("stops where it is when the process it was typing into is replaced", async () => {
    activity.set("live", OPEN);
    write.mockImplementationOnce(() => (activity.delete("live"), "written"));
    expect(await live([[1]])).toEqual({ ok: false, reason: "partial" });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("refuses one nothing has counted the typing of", async () => {
    activity.set("live", OPEN);
    typing.dialog = undefined;
    expect(await live([[1]])).toEqual(refused);
  });

  it("answers one that is open and watched", async () => {
    activity.set("live", OPEN);
    expect(await live([[1]])).toEqual({ ok: true });
  });
});

describe("answerQuestionOnHost for every other client", () => {
  const ask = () => answerQuestionOnHost("shared", "t1", [[1]], async () => CALLS());
  beforeEach(() => {
    write.mockClear();
    typing.dialog = undefined;
  });
  afterEach(() => {
    Object.assign(typing, { dialog: "t1", generation: 0, others: 0 });
    activity.delete("shared");
    forgetAnsweredQuestion("shared");
  });

  // What was typed into it before the restart was not counted, so its cursor may be on any row.
  it("types nothing into a question a restart left open, and does not call it answered", async () => {
    activity.set("shared", OPEN);
    expect(await ask()).toEqual({ ok: false, reason: "unwritable" });
    expect(await answerQuestionOnHost("shared", "t1", undefined, async () => CALLS(), "in words")).toEqual({ ok: false, reason: "unwritable" });
    expect(write).not.toHaveBeenCalled();
    typing.dialog = "t1";
    expect(await ask()).toEqual({ ok: true });
  });

  it("refuses one that was never recorded as one for the terminal, since nothing says it was answered", async () => {
    activity.set("shared", { working: true });
    expect(await ask()).toEqual({ ok: false, reason: "unwritable" });
    expect(write).not.toHaveBeenCalled();
  });

  it("does not call it answered when the typing was counted for another dialog, now over", async () => {
    activity.set("shared", OPEN);
    typing.dialog = "permission";
    expect(await ask()).toEqual({ ok: false, reason: "unwritable" });
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ["before it was asked", 0],
    ["in the pause before the first key", 5],
  ])("does not call it answered when something was typed %s", async (_when, afterMs) => {
    [typing.dialog, typing.others] = ["t1", afterMs === 0 ? 1 : 0];
    activity.set("shared", OPEN);
    const whileRead = async () => {
      if (afterMs > 0) setTimeout(() => Object.assign(typing, { others: 1 }), afterMs);
      return CALLS();
    };
    expect(await answerQuestionOnHost("shared", "t1", [[1]], whileRead)).toEqual({ ok: false, reason: "unwritable" });
    typing.others = 1;
    expect(await answerQuestionOnHost("shared", "t1", [[1]], async () => CALLS(), undefined, true)).toEqual({ ok: false, reason: "closed" });
    expect(write).not.toHaveBeenCalled();
    // One it left the record of has been answered, or is over.
    activity.set("shared", OPEN);
    const leaves = async () => (activity.set("shared", { working: true }), CALLS());
    expect(await answerQuestionOnHost("shared", "t1", [[1]], leaves)).toEqual({ ok: false, reason: "closed" });
  });

  const WITH_ANOTHER = { dialogs: [{ kind: "permission" as const, at: 1, agentId: "sub" }, ...OPEN.dialogs] };

  it("types nothing while another agent's dialog is open too, which the screen may be showing", async () => {
    activity.set("shared", WITH_ANOTHER);
    expect(await ask()).toEqual({ ok: false, reason: "unwritable" });
    expect(await answerQuestionOnHost("shared", "t1", undefined, async () => CALLS(), "in words")).toEqual({ ok: false, reason: "unwritable" });
    expect(write).not.toHaveBeenCalled();
  });

  const FORM_TOO = { dialogs: [...OPEN.dialogs, { kind: "form" as const, at: 2, agentId: "sub" }] };
  const PERMISSION_TOO = (): void => {
    activity.set("shared", WITH_ANOTHER);
    [typing.dialog, typing.generation] = ["permission", 1];
  };
  it.each([
    ["a form", () => void activity.set("shared", FORM_TOO)],
    ["a permission request, which takes the count of the typing", PERMISSION_TOO],
  ])("does not call the question answered when %s of another agent opens before the first key", async (_what, opens) => {
    typing.dialog = "t1";
    activity.set("shared", OPEN);
    const whileRead = async () => {
      opens();
      return CALLS();
    };
    expect(await answerQuestionOnHost("shared", "t1", [[1]], whileRead)).toEqual({ ok: false, reason: "unwritable" });
    activity.set("shared", OPEN);
    [typing.dialog, typing.generation] = ["t1", 0];
    const inThePause = async () => {
      setTimeout(opens, 5);
      return CALLS();
    };
    expect(await answerQuestionOnHost("shared", "t1", [[1]], inThePause)).toEqual({ ok: false, reason: "unwritable" });
    expect(write).not.toHaveBeenCalled();
  });

  it("stops where it is when another agent's dialog opens between two keys", async () => {
    typing.dialog = "t1";
    activity.set("shared", OPEN);
    write.mockImplementationOnce(() => {
      activity.set("shared", WITH_ANOTHER);
      return "written";
    });
    expect(await ask()).toEqual({ ok: false, reason: "partial" });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("calls one closed that left the record, or whose call ended, while it was being read", async () => {
    activity.set("shared", OPEN);
    const leaves = async () => {
      activity.set("shared", { working: true });
      return CALLS();
    };
    expect(await answerQuestionOnHost("shared", "t1", [[1]], leaves)).toEqual({ ok: false, reason: "closed" });
    expect(await answerQuestionOnHost("shared", "t1", [[1]], async () => [])).toEqual({ ok: false, reason: "closed" });
  });
});

describe("answerQuestionOnHost picks", () => {
  it("reads the pane's rows", async () => {
    expect(await answer([[1]])).toEqual({ result: { ok: true }, keys: [DOWN, ENTER] });
  });

  // The phone's shape. Identical keystrokes, or the two clients disagree about what the user chose.
  it("reads the phone's wrapped rows the same way", async () => {
    expect(await answer([{ options: [1] }])).toEqual({ result: { ok: true }, keys: [DOWN, ENTER] });
  });

  it("reads a multi-select row from either shape", async () => {
    const pane = await answer([[0, 1]], true);
    const phone = await answer([{ options: [0, 1] }], true);
    expect(pane.result).toEqual({ ok: true });
    expect(phone.keys).toEqual(pane.keys);
  });

  it("refuses a wrapper holding something that is not indexes", async () => {
    expect(await answer([{ options: ["1"] }])).toEqual({ result: { ok: false, reason: "bad-picks" }, keys: [] });
    expect(await answer([{ options: "1" }])).toEqual({ result: { ok: false, reason: "bad-picks" }, keys: [] });
    expect(await answer([{ nope: [1] }])).toEqual({ result: { ok: false, reason: "bad-picks" }, keys: [] });
  });

  // Neither client sends this, so reading it would be guessing at what somebody meant.
  it("refuses a wrapper inside a wrapper", async () => {
    expect(await answer([{ options: { options: [1] } }])).toEqual({ result: { ok: false, reason: "bad-picks" }, keys: [] });
  });

  it("still refuses what neither shape allows", async () => {
    expect(await answer("1")).toEqual({ result: { ok: false, reason: "bad-picks" }, keys: [] });
    expect(await answer([1])).toEqual({ result: { ok: false, reason: "bad-picks" }, keys: [] });
  });
});

// What the phone is offered. A denial or an Esc sends no hook, so the record alone keeps calling the
// dialog open: one answered from here, or one no longer on screen, must not come back as a card.
describe("openPermissionOnHost", async () => {
  const { openPermissionOnHost, answerPermissionOnHost } = await import("../../../server/session/answerQuestionOnHost");
  const { permissionAsks, ptys } = await import("../../../server/session/registry");
  const { fakePtyEntry } = await import("../../helpers/fakePtyEntry");
  const { forgetAnsweredQuestion } = await import("../../../server/session/answerQuestion");
  const INPUT = { command: "touch x", description: "Run it" };
  const calls = async () => [{ toolUseId: "toolu_1", toolName: "Bash", toolInput: INPUT, status: "running" }];
  const DIALOG = [
    " Bash command\n Run it\n╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌\n touch x\n╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌\n Do you want to proceed?",
    " ❯ 1. Yes",
    "   2. No",
    "",
    " esc to cancel",
  ].join("\n");
  const { PERMISSION_DIALOG } = await import("../../../server/session/permissionPrompt");
  beforeEach(() => Object.assign(typing, { others: 0, generation: 0, dialog: PERMISSION_DIALOG }));
  afterEach(() => Object.assign(typing, { others: 0, generation: 0, dialog: "t1" }));

  it("offers a dialog that is on screen, and stops once it has been answered from here", async () => {
    permissionAsks.set("op1", { toolName: "Bash", toolInput: INPUT });
    expect(await openPermissionOnHost("op1", calls, async () => DIALOG)).toEqual({
      sessionId: "op1",
      toolUseId: "toolu_1",
      toolName: "Bash",
      summary: "touch x",
    });
    write.mockClear();
    expect(await answerPermissionOnHost("op1", "toolu_1", false, calls, async () => DIALOG)).toEqual({ ok: true });
    expect(write.mock.calls).toEqual([["op1", "2"]]);
    expect(await openPermissionOnHost("op1", calls, async () => DIALOG)).toBeNull();
    forgetAnsweredQuestion("op1");
    permissionAsks.delete("op1");
  });

  // Offered only if an answer would be accepted: replaced while the screen is read (or typed into),
  // and every answer would be refused, so the card would only invite a failure.
  it("offers nothing once the dialog is replaced while the screen is read", async () => {
    permissionAsks.set("op3", { toolName: "Bash", toolInput: INPUT });
    const replaced = async () => {
      permissionAsks.set("op3", { toolName: "Bash", toolInput: INPUT });
      return DIALOG;
    };
    expect(await openPermissionOnHost("op3", calls, replaced)).toBeNull();
    permissionAsks.delete("op3");
  });

  // The same checks the answer makes, so a card is never offered that its answer would refuse.
  it("offers nothing once the dialog has been typed into, before or during the screen read", async () => {
    permissionAsks.set("op4", { toolName: "Bash", toolInput: INPUT });
    typing.others = 1;
    expect(await openPermissionOnHost("op4", calls, async () => DIALOG)).toBeNull();
    typing.others = 0;
    const typedDuring = async () => {
      typing.others = 1;
      return DIALOG;
    };
    expect(await openPermissionOnHost("op4", calls, typedDuring)).toBeNull();
    permissionAsks.delete("op4");
  });

  it("offers nothing when another dialog opened during the read, the recorded ask unchanged", async () => {
    permissionAsks.set("op5", { toolName: "Bash", toolInput: INPUT });
    const reopened = async () => {
      typing.generation += 1;
      return DIALOG;
    };
    expect(await openPermissionOnHost("op5", calls, reopened)).toBeNull();
    permissionAsks.delete("op5");
  });

  it("offers nothing while the typing watch belongs to a question", async () => {
    permissionAsks.set("op6", { toolName: "Bash", toolInput: INPUT });
    typing.dialog = "t1";
    expect(await openPermissionOnHost("op6", calls, async () => DIALOG)).toBeNull();
    permissionAsks.delete("op6");
  });

  // The adapter's last check, beside the write: a pane in a tmux mode (or one tmux cannot ask)
  // would take the digit itself. Nothing is written or claimed, so the next try still answers.
  it("answers only once the pane takes keys again", async () => {
    permissionAsks.set("op8", { toolName: "Bash", toolInput: INPUT });
    write.mockClear();
    pane.takesKeys = false;
    expect(await answerPermissionOnHost("op8", "toolu_1", true, calls, async () => DIALOG)).toEqual({ ok: false, reason: "closed" });
    pane.takesKeys = null;
    expect(await answerPermissionOnHost("op8", "toolu_1", true, calls, async () => DIALOG)).toEqual({ ok: false, reason: "closed" });
    expect(write).not.toHaveBeenCalled();
    pane.takesKeys = true;
    expect(await answerPermissionOnHost("op8", "toolu_1", true, calls, async () => DIALOG)).toEqual({ ok: true });
    expect(write).toHaveBeenCalledWith("op8", "1");
    forgetAnsweredQuestion("op8");
    permissionAsks.delete("op8");
  });

  // A screen that could not be read is a failed poll, so the phone asks again rather than reading
  // "no dialog" and offering its number chips.
  it("fails the poll when the screen cannot be read", async () => {
    permissionAsks.set("op7", { toolName: "Bash", toolInput: INPUT });
    await expect(openPermissionOnHost("op7", calls, async () => Promise.reject(new Error("in a tmux mode")))).rejects.toThrow("in a tmux mode");
    permissionAsks.delete("op7");
  });

  it("offers nothing once the screen no longer shows it", async () => {
    permissionAsks.set("op2", { toolName: "Bash", toolInput: INPUT });
    expect(await openPermissionOnHost("op2", calls, async () => "❯ ")).toBeNull();
    permissionAsks.delete("op2");
  });

  // The PTY that was read is the one a card promises an answer through: gone or replaced during the
  // reads, the card would point at a client that is no longer there.
  it("offers nothing when the PTY goes away or is replaced during the reads", async () => {
    permissionAsks.set("op11", { toolName: "Bash", toolInput: INPUT });
    ptys.set("op11", fakePtyEntry({ tmux: true }));
    const goneDuringCapture = async () => {
      ptys.delete("op11");
      return DIALOG;
    };
    expect(await openPermissionOnHost("op11", calls, goneDuringCapture)).toBeNull();
    ptys.set("op11", fakePtyEntry({ tmux: true }));
    let reads = 0;
    const replacedAtLastRead = async () => {
      reads += 1;
      if (reads === 2) ptys.set("op11", fakePtyEntry({ tmux: true }));
      return calls();
    };
    expect(await openPermissionOnHost("op11", replacedAtLastRead, async () => DIALOG)).toBeNull();
    expect((await openPermissionOnHost("op11", calls, async () => DIALOG))?.toolUseId).toBe("toolu_1");
    ptys.delete("op11");
    permissionAsks.delete("op11");
  });

  // An answer types through the PTY it started with: replaced during the screen read or at the last
  // record read, the key would reach another client, so nothing is written or claimed.
  it("answers nothing when the PTY is replaced during the reads", async () => {
    permissionAsks.set("op13", { toolName: "Bash", toolInput: INPUT });
    ptys.set("op13", fakePtyEntry({ tmux: true }));
    write.mockClear();
    const replacedDuringCapture = async () => {
      ptys.set("op13", fakePtyEntry({ tmux: true }));
      return DIALOG;
    };
    expect(await answerPermissionOnHost("op13", "toolu_1", true, calls, replacedDuringCapture)).toEqual({ ok: false, reason: "closed" });
    let reads = 0;
    const replacedAtLastRead = async () => {
      reads += 1;
      if (reads === 2) ptys.set("op13", fakePtyEntry({ tmux: true }));
      return calls();
    };
    expect(await answerPermissionOnHost("op13", "toolu_1", true, replacedAtLastRead, async () => DIALOG)).toEqual({ ok: false, reason: "closed" });
    expect(write).not.toHaveBeenCalled();
    expect(await answerPermissionOnHost("op13", "toolu_1", true, calls, async () => DIALOG)).toEqual({ ok: true });
    expect(write.mock.calls).toEqual([["op13", "1"]]);
    forgetAnsweredQuestion("op13");
    ptys.delete("op13");
    permissionAsks.delete("op13");
  });

  // The record read after the screen is the one judged: a call that finished, or another call, by then
  // means the screen in hand is not this dialog's, even with the ask and the PTY unchanged.
  it("offers nothing when the record moves on during the screen read", async () => {
    permissionAsks.set("op12", { toolName: "Bash", toolInput: INPUT });
    const secondRead = (second: Awaited<ReturnType<typeof calls>>) => {
      let reads = 0;
      return async () => {
        reads += 1;
        return reads === 1 ? calls() : second;
      };
    };
    const finished = [{ toolUseId: "toolu_1", toolName: "Bash", toolInput: INPUT, status: "completed" }];
    const another = [{ toolUseId: "toolu_2", toolName: "Bash", toolInput: INPUT, status: "running" }];
    expect(await openPermissionOnHost("op12", secondRead(finished), async () => DIALOG)).toBeNull();
    expect(await openPermissionOnHost("op12", secondRead(another), async () => DIALOG)).toBeNull();
    permissionAsks.delete("op12");
  });

  it("offers nothing for a bash dialog showing another command", async () => {
    permissionAsks.set("op10", { toolName: "Bash", toolInput: INPUT });
    expect(await openPermissionOnHost("op10", calls, async () => DIALOG.replace(" touch x\n", " rm -rf x\n"))).toBeNull();
    expect((await openPermissionOnHost("op10", calls, async () => DIALOG))?.toolUseId).toBe("toolu_1");
    permissionAsks.delete("op10");
  });

  it("offers an edit dialog only when it names the recorded call's file", async () => {
    const input = { file_path: "/repo/app.ts", old_string: "a", new_string: "b" };
    const editCalls = async () => [{ toolUseId: "toolu_1", toolName: "Edit", toolInput: input, status: "running" }];
    const editDialog = (name: string) => async () => [` Do you want to make this edit to ${name}?`, " ❯ 1. Yes", "   2. No", ""].join("\n");
    permissionAsks.set("op9", { toolName: "Edit", toolInput: input });
    expect(await openPermissionOnHost("op9", editCalls, editDialog("other.ts"))).toBeNull();
    expect((await openPermissionOnHost("op9", editCalls, editDialog("app.ts")))?.toolUseId).toBe("toolu_1");
    permissionAsks.delete("op9");
  });
});
