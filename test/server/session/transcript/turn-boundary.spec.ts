// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  continuesTurn,
  emptyTurnBoundary,
  isTurnBoundaryState,
  opensTurn,
  startsCommandTurn,
  windowTurnBoundary,
} from "../../../../server/session/transcript/turn-boundary.js";
import {
  conversationTurnsFromParsed,
  currentTurnToolNamesFromParsed,
  latestMeaningfulUserPromptFromParsed,
  latestUserPromptFromParsed,
  turnOpeningPrompt,
} from "../../../../server/session/transcript/transcript.js";
import { lastTurnFromClaudeParsed } from "../../../../server/session/transcript/last-turn.js";
import { transcriptPrompts } from "../../../../server/session/transcript/prompt-history.js";
import { copySummaryState, emptySummaryState, foldSummary, summaryPartsOf } from "../../../../server/session/transcript/summary-scan.js";
import { emptyTranscriptScan, foldTranscriptView, transcriptViewOf } from "../../../../server/session/transcript/transcript-view.js";
import { emptyConversationState, foldConversationRecord } from "../../../../server/backends/library/conversation-fold.js";

type JsonRecord = Record<string, unknown>;

const RESPONSE_MAX = 500;
const SKILL_BODY = "Base directory for this skill: /home/u/.claude/skills/clone-as\n\n# clone-as\nDo the thing.";
const IMAGE_NOTE = "[Image: source: /tmp/shot.png]";

const typed = (text: string, promptId?: string): JsonRecord => ({
  type: "user",
  timestamp: "2026-11-26T00:00:00.000Z",
  ...(promptId === undefined ? {} : { promptId }),
  message: { role: "user", content: text },
});
const meta = (text: string, promptId?: string, extra: JsonRecord = {}): JsonRecord => ({
  ...typed("", promptId),
  isMeta: true,
  ...extra,
  message: { role: "user", content: [{ type: "text", text }] },
});
const toolUse = (name: string): JsonRecord => ({
  type: "assistant",
  message: { role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id: `toolu_${name}`, name, input: {} }] },
});
const toolResult = (promptId?: string): JsonRecord => ({
  type: "user",
  ...(promptId === undefined ? {} : { promptId }),
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_x", content: "ok" }] },
});
const reply = (text: string): JsonRecord => ({
  type: "assistant",
  message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }] },
});

// prompt -> Skill -> its body -> Bash -> answer, then another session's message opens the next turn.
const skillTurn = (id: string | undefined): JsonRecord[] => [
  typed("clone this repo as foo", id),
  toolUse("Skill"),
  toolResult(id),
  meta(SKILL_BODY, id, { sourceToolUseID: "toolu_Skill" }),
  toolUse("Bash"),
  toolResult(id),
  reply("cloned"),
];
const peerTurn: JsonRecord[] = [meta("Another Claude session sent a message: review PR 1", "p2", { origin: { kind: "peer" } }), reply("reviewed")];
const transcript = [...skillTurn("p1"), ...peerTurn];

describe("opensTurn", () => {
  it("a meta record opens on a new promptId and not on the one already open", () => {
    const state = emptyTurnBoundary();
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(true);
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(false);
    expect(opensTurn(state, { isMeta: true, promptId: "b" })).toBe(true);
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(true);
  });

  it("a meta record with no usable promptId opens nothing and leaves the open id alone", () => {
    const state = emptyTurnBoundary();
    opensTurn(state, { promptId: "a" });
    [{ isMeta: true }, { isMeta: true, promptId: "" }, { isMeta: true, promptId: 7 }, { isMeta: true, promptId: null }].forEach((record) =>
      expect(opensTurn(state, record)).toBe(false),
    );
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(false);
  });

  it("a typed record always opens, whatever its promptId", () => {
    const state = emptyTurnBoundary();
    [{}, { promptId: "" }, { promptId: 7 }, { promptId: "a" }, { promptId: "a" }, { isMeta: false, promptId: "a" }, { isMeta: "true", promptId: "a" }].forEach(
      (record) => expect(opensTurn(state, record)).toBe(true),
    );
  });

  it("a typed prompt sharing the id of a resume's meta record still opens a turn (Claude Desktop)", () => {
    const state = emptyTurnBoundary();
    expect(opensTurn(state, { isMeta: true, promptId: "r" })).toBe(true);
    expect(opensTurn(state, { promptId: "r", origin: { kind: "human" } })).toBe(true);
    expect(opensTurn(state, { isMeta: true, promptId: "r" })).toBe(false);
  });

  it("a typed record takes the id, so a meta record under it is the same turn", () => {
    const state = emptyTurnBoundary();
    opensTurn(state, { promptId: "a" });
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(false);
    opensTurn(state, {});
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(true);
  });
});

describe("continuesTurn", () => {
  it("takes the id as the open turn's, so a meta record under it is the same turn", () => {
    const state = emptyTurnBoundary();
    continuesTurn(state, { promptId: "a" });
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(false);
  });

  it("leaves the open id alone for a record without a usable one", () => {
    [{}, { promptId: "" }, { promptId: 3 }].forEach((record) => {
      const state = emptyTurnBoundary();
      opensTurn(state, { promptId: "a" });
      continuesTurn(state, record);
      expect(state.openPromptId).toBe("a");
    });
  });
});

describe("a window that starts mid-file (#3553)", () => {
  it("an unsubmitted meta record before anything else opens nothing and names the open turn", () => {
    const state = windowTurnBoundary();
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(false);
    expect(state).toEqual({ openPromptId: "a", known: true });
    expect(opensTurn(state, { isMeta: true, promptId: "a" })).toBe(false);
    expect(opensTurn(state, { isMeta: true, promptId: "b" })).toBe(true);
  });

  it("a submitted meta record opens a turn even there: another session's message, a wakeup prompt", () => {
    ["system", "typed", "sdk"].forEach((promptSource) => expect(opensTurn(windowTurnBoundary(), { isMeta: true, promptId: "a", promptSource })).toBe(true));
  });

  it("an empty or non-string promptSource is not a submission", () => {
    [{ promptSource: "" }, { promptSource: 1 }, { promptSource: null }].forEach((extra) =>
      expect(opensTurn(windowTurnBoundary(), { isMeta: true, promptId: "a", ...extra })).toBe(false),
    );
  });

  it("a typed record opens there as anywhere", () => {
    expect(opensTurn(windowTurnBoundary(), { promptId: "a" })).toBe(true);
    expect(opensTurn(windowTurnBoundary(), {})).toBe(true);
  });

  it("a meta record without an id leaves the state unknown", () => {
    const state = windowTurnBoundary();
    expect(opensTurn(state, { isMeta: true })).toBe(false);
    expect(state.known).toBe(false);
  });

  it("a slash command's record ends the unknown state without claiming an id, so its expansion opens", () => {
    const state = windowTurnBoundary();
    startsCommandTurn(state);
    expect(state).toEqual({ openPromptId: null, known: true });
    expect(opensTurn(state, { isMeta: true, promptId: "c" })).toBe(true);
  });

  it("a tool result ends the unknown state too", () => {
    const state = windowTurnBoundary();
    continuesTurn(state, { promptId: "a" });
    expect(state).toEqual({ openPromptId: "a", known: true });
  });

  it("the readers keep a body at the window's head out, and keep the turns after it", () => {
    const window = [...skillTurn("p1"), ...peerTurn].slice(3);
    const users = conversationTurnsFromParsed(window, windowTurnBoundary()).filter((turn) => turn.role === "user");
    expect(users.map((turn) => turn.text)).toEqual(["Another Claude session sent a message: review PR 1"]);
    expect(latestUserPromptFromParsed(skillTurn("p1").slice(3))).toBe(SKILL_BODY);
    expect(lastTurnFromClaudeParsed(window, windowTurnBoundary())).toEqual({ prompt: "Another Claude session sent a message: review PR 1", reply: "reviewed" });
    expect(lastTurnFromClaudeParsed(skillTurn("p1").slice(3), windowTurnBoundary())).toEqual({ prompt: null, reply: "cloned" });
    expect(transcriptPrompts(window, 10, windowTurnBoundary()).map((entry) => entry.text)).toEqual(["Another Claude session sent a message: review PR 1"]);
  });

  it("an image note at the window's head is kept out the same way", () => {
    const users = conversationTurnsFromParsed([meta(IMAGE_NOTE, "p1"), reply("it is a cat")], windowTurnBoundary()).filter((turn) => turn.role === "user");
    expect(users).toEqual([]);
  });

  it("a slash command at the window's head still opens its turn with its expansion", () => {
    const command = typed("<command-message>clone-as</command-message>\n<command-name>/clone-as</command-name>", "c1");
    const window = [command, meta(SKILL_BODY, "c1"), toolUse("Bash"), toolResult("c1"), reply("cloned")];
    const users = conversationTurnsFromParsed(window, windowTurnBoundary()).filter((turn) => turn.role === "user");
    expect(users.map((turn) => turn.text)).toEqual([SKILL_BODY]);
  });

  it("the view drops a body at the window's head as the fragment before the first turn", () => {
    const scan = emptyTranscriptScan();
    const boundary = windowTurnBoundary();
    [...skillTurn("p1"), ...peerTurn].slice(3).forEach((record) => foldTranscriptView(scan, record, boundary));
    const view = transcriptViewOf(scan, true);
    if (view.status !== "ok") throw new Error(`expected turns, got ${view.status}`);
    expect(view.turns).toHaveLength(1);
    expect(view.turns[0]?.rows[0]?.text).toContain("Another Claude session sent a message");
    expect(view.truncated).toBe(true);
  });
});

describe("isTurnBoundaryState", () => {
  it("accepts what the fold writes and nothing else", () => {
    [emptyTurnBoundary(), windowTurnBoundary(), { openPromptId: "a", known: true }].forEach((value) => expect(isTurnBoundaryState(value)).toBe(true));
    [undefined, null, "a", [], {}, { openPromptId: null }, { openPromptId: 1, known: true }, { openPromptId: null, known: "yes" }].forEach((value) =>
      expect(isTurnBoundaryState(value)).toBe(false),
    );
  });
});

describe("turnOpeningPrompt", () => {
  it("a harness tag does not claim the id, so the typed prompt under it still opens the turn", () => {
    const state = emptyTurnBoundary();
    expect(turnOpeningPrompt(state, typed("<local-command-caveat>x</local-command-caveat>", "a"))).toBeNull();
    expect(turnOpeningPrompt(state, typed("fix it", "a"))).toBe("fix it");
  });

  it("a tool result never opens a turn, and teaches the open turn's id", () => {
    const state = emptyTurnBoundary();
    expect(turnOpeningPrompt(state, toolResult("a"))).toBeNull();
    expect(turnOpeningPrompt(state, meta(SKILL_BODY, "a"))).toBeNull();
    expect(turnOpeningPrompt(state, typed("fix it", "a"))).toBe("fix it");
  });

  it("a tagged record does not teach its id: a slash command's expansion still opens its turn", () => {
    const state = emptyTurnBoundary();
    turnOpeningPrompt(state, typed("first", "p0"));
    expect(turnOpeningPrompt(state, typed("<command-name>/clone-as</command-name>", "p1"))).toBeNull();
    expect(turnOpeningPrompt(state, meta(SKILL_BODY, "p1"))).toBe(SKILL_BODY);
  });

  it("is null for anything that is not a user record", () => {
    [reply("hi"), { type: "summary" }, {}, { type: "user" }, { type: "user", message: null }].forEach((record) =>
      expect(turnOpeningPrompt(emptyTurnBoundary(), record)).toBeNull(),
    );
  });
});

describe("a skill's body is not a prompt (#3546)", () => {
  it("keeps the turn whole in the conversation turns", () => {
    const users = conversationTurnsFromParsed(transcript).filter((turn) => turn.role === "user");
    expect(users.map((turn) => turn.text)).toEqual(["clone this repo as foo", "Another Claude session sent a message: review PR 1"]);
  });

  it("leaves the typed prompt as the latest one, and the turn's tools uncut, mid-turn", () => {
    const midTurn = skillTurn("p1").slice(0, 5);
    expect(latestUserPromptFromParsed(midTurn)).toBe("clone this repo as foo");
    expect(currentTurnToolNamesFromParsed(midTurn)).toEqual(["Skill", "Bash"]);
  });

  it("pairs the answer with the prompt typed", () => {
    expect(lastTurnFromClaudeParsed(skillTurn("p1"))).toEqual({ prompt: "clone this repo as foo", reply: "cloned" });
    expect(lastTurnFromClaudeParsed(transcript)).toEqual({ prompt: "Another Claude session sent a message: review PR 1", reply: "reviewed" });
  });

  it("an image note does not stand in for the prompt it follows", () => {
    const records = [typed("what is wrong here", "p1"), toolUse("Read"), toolResult("p1"), meta(IMAGE_NOTE, "p1")];
    expect(latestUserPromptFromParsed(records)).toBe("what is wrong here");
  });

  it("lists only the prompts in the transcript fallback of the prompt history", () => {
    expect(transcriptPrompts(transcript).map((entry) => entry.text)).toEqual(["clone this repo as foo", "Another Claude session sent a message: review PR 1"]);
  });

  it("the summary fold counts two turns and resumes to the same answer from any record", () => {
    const whole = emptySummaryState();
    transcript.forEach((record) => foldSummary(whole, record));
    const parts = summaryPartsOf(whole, RESPONSE_MAX);
    expect(parts.userTurns).toBe(2);
    expect(parts.lastPrompt).toBe("Another Claude session sent a message: review PR 1");
    transcript.forEach((_, cut) => {
      const head = emptySummaryState();
      transcript.slice(0, cut).forEach((record) => foldSummary(head, record));
      const resumed = JSON.parse(JSON.stringify(copySummaryState(head)));
      transcript.slice(cut).forEach((record) => foldSummary(resumed, record));
      expect(summaryPartsOf(resumed, RESPONSE_MAX), `cut ${cut}`).toEqual(parts);
    });
  });

  it("the summary's tool names keep the Skill call mid-turn", () => {
    const state = emptySummaryState();
    skillTurn("p1")
      .slice(0, 5)
      .forEach((record) => foldSummary(state, record));
    expect(summaryPartsOf(state, RESPONSE_MAX).toolNames).toEqual(["Skill", "Bash"]);
  });

  it("the conversation view shows one turn without the skill's body, and the peer message as the next", () => {
    const scan = emptyTranscriptScan();
    const boundary = emptyTurnBoundary();
    transcript.forEach((record) => foldTranscriptView(scan, record, boundary));
    const view = transcriptViewOf(scan, false);
    if (view.status !== "ok") throw new Error(`expected turns, got ${view.status}`);
    expect(view.turns).toHaveLength(2);
    const texts = view.turns.flatMap((turn) => turn.rows.map((row) => row.text));
    expect(texts.some((text) => text.includes("Base directory for this skill"))).toBe(false);
    expect(view.turns[0]?.rows[0]).toMatchObject({ kind: "user", text: "clone this repo as foo" });
    expect(view.turns[1]?.rows[0]?.text).toContain("Another Claude session sent a message");
  });

  it("the Library indexes the two prompts, keeping a message from another session", () => {
    const state = emptyConversationState();
    const users = transcript.flatMap((record) => foldConversationRecord(state, record) ?? []).filter((turn) => turn.role === "user");
    expect(users.map((turn) => turn.text)).toEqual(["clone this repo as foo", "Another Claude session sent a message: review PR 1"]);
    expect(state.userTurns).toBe(2);
  });

  it("a window that opens mid-turn, at the Skill call or its result, keeps the body out", () => {
    const whole = skillTurn("p1");
    [1, 2].forEach((from) => {
      const users = conversationTurnsFromParsed(whole.slice(from)).filter((turn) => turn.role === "user");
      expect(users, `from ${from}`).toEqual([]);
      expect(latestUserPromptFromParsed(whole.slice(from)), `from ${from}`).toBeNull();
    });
  });

  it("a read from the file's start takes a leading meta body as the prompt it is there", () => {
    const users = conversationTurnsFromParsed(skillTurn("p1").slice(3)).filter((turn) => turn.role === "user");
    expect(users.map((turn) => turn.text)).toEqual([SKILL_BODY]);
  });

  it("a transcript with no promptId still keeps a meta skill body out", () => {
    const users = conversationTurnsFromParsed(skillTurn(undefined)).filter((turn) => turn.role === "user");
    expect(users.map((turn) => turn.text)).toEqual(["clone this repo as foo"]);
  });

  it("a transcript with no promptId opens a turn on every typed prompt, as before the rule", () => {
    const users = conversationTurnsFromParsed([typed("one"), reply("a"), typed("two"), typed("three")]).filter((turn) => turn.role === "user");
    expect(users.map((turn) => turn.text)).toEqual(["one", "two", "three"]);
  });
});

// The shape every peer message on disk has — the lead-in AND the tag — which the fixture above
// leaves out. A background agent's hand-back is one of them (#3980).
describe("a peer message as Claude Code records it", () => {
  const PEER = 'Another Claude session sent a message:\n<agent-message from="a4035">\n[Subagent hand-back] report\n</agent-message>';
  const records = [
    typed("run the probe in the background", "p1"),
    reply("started"),
    meta(PEER, "p2", { promptSource: "system", origin: { kind: "peer", handback: true } }),
    reply("the agent is done"),
  ];

  it("still opens a turn of its own, with its reply in it", () => {
    const turns = conversationTurnsFromParsed(records);
    expect(turns.map((turn) => turn.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(turns[2]?.text).toBe(PEER);
    expect(turns[3]?.text).toBe("the agent is done");
    expect(lastTurnFromClaudeParsed(records)).toEqual({ prompt: PEER, reply: "the agent is done" });
  });

  it("is still shown as its own turn in the transcript view", () => {
    const scan = emptyTranscriptScan();
    const boundary = emptyTurnBoundary();
    records.forEach((record) => foldTranscriptView(scan, record, boundary));
    const view = transcriptViewOf(scan, false);
    if (view.status !== "ok") throw new Error(`expected turns, got ${view.status}`);
    expect(view.turns).toHaveLength(2);
  });

  it("is not taken for the latest prompt the user gave", () => {
    expect(latestUserPromptFromParsed(records)).toBe("run the probe in the background");
    expect(latestMeaningfulUserPromptFromParsed(records)).toBe("run the probe in the background");
    const state = emptySummaryState();
    records.forEach((record) => foldSummary(state, record));
    expect(summaryPartsOf(state, RESPONSE_MAX).lastPrompt).toBe("run the probe in the background");
  });
});
