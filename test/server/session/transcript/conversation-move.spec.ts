// @vitest-environment node
import { describe, it, expect } from "vitest";
import { changesConversation, conversationMove, type ConversationMoveInput } from "../../../../server/session/transcript/conversation-move.js";

const OWN = "11111111-2222-4333-8444-555555555555";
const SUCCESSOR = "22222222-3333-4444-8555-666666666666";
const PICKED = "33333333-4444-4555-8666-777777777777";

const input = (over: Partial<ConversationMoveInput> = {}): ConversationMoveInput => ({
  source: "resume",
  sessionId: OWN,
  claudeId: PICKED,
  recordedSuccessor: undefined,
  marked: false,
  ...over,
});

describe("conversationMove", () => {
  describe("/clear", () => {
    it.each([
      ["no mark", input({ source: "clear", claudeId: PICKED })],
      ["already marked", input({ source: "clear", claudeId: PICKED, marked: true, recordedSuccessor: SUCCESSOR })],
      // A hook that named no id still froze our transcript.
      ["no id in the hook", input({ source: "clear", claudeId: null })],
      // Even the recorded successor: a second /clear leaves that conversation too.
      ["the recorded successor", input({ source: "clear", claudeId: SUCCESSOR, marked: true, recordedSuccessor: SUCCESSOR })],
      ["our own id", input({ source: "clear", claudeId: OWN })],
    ])("marks (%s)", (_label, given) => {
      expect(conversationMove(given)).toBe("mark");
    });
  });

  describe("/resume", () => {
    it("marks when claude moved to another conversation", () => {
      expect(conversationMove(input())).toBe("mark");
    });

    it("re-marks when it moves on from the recorded successor to a third conversation", () => {
      expect(conversationMove(input({ claudeId: PICKED, marked: true, recordedSuccessor: SUCCESSOR }))).toBe("mark");
    });

    // Our own `--resume <successor>` announces itself this way after every restart.
    it("leaves the mark alone when claude is on the recorded successor", () => {
      expect(conversationMove(input({ claudeId: SUCCESSOR, marked: true, recordedSuccessor: SUCCESSOR }))).toBe("none");
    });

    it("unmarks when claude came back to our own transcript", () => {
      expect(conversationMove(input({ claudeId: OWN, marked: true, recordedSuccessor: SUCCESSOR }))).toBe("unmark");
    });

    // An ordinary `--resume <own id>` of a session that was never moved.
    it("does nothing on our own id when there is no mark", () => {
      expect(conversationMove(input({ claudeId: OWN, marked: false }))).toBe("none");
    });

    it("does nothing when the hook named no usable id", () => {
      expect(conversationMove(input({ claudeId: null }))).toBe("none");
      expect(conversationMove(input({ claudeId: null, marked: true, recordedSuccessor: SUCCESSOR }))).toBe("none");
    });

    it("does nothing for an empty id", () => {
      expect(conversationMove(input({ claudeId: "" }))).toBe("none");
    });
  });

  // ← moves the same conversation to a forked process under a new id (#3538).
  describe("fork", () => {
    it("follows the forked id", () => {
      expect(conversationMove(input({ source: "fork" }))).toBe("follow");
    });

    // A second ← forks again from the successor.
    it("follows again when it forks on from the recorded successor", () => {
      expect(conversationMove(input({ source: "fork", claudeId: PICKED, marked: true, recordedSuccessor: SUCCESSOR }))).toBe("follow");
    });

    it.each([
      ["no usable id", input({ source: "fork", claudeId: null })],
      ["an empty id", input({ source: "fork", claudeId: "" })],
      ["our own id", input({ source: "fork", claudeId: OWN })],
      ["the recorded successor", input({ source: "fork", claudeId: SUCCESSOR, marked: true, recordedSuccessor: SUCCESSOR })],
    ])("does nothing for %s", (_label, given) => {
      expect(conversationMove(given)).toBe("none");
    });
  });

  // Back to the transcript a still-empty fork left: what the restart resumes (#3860).
  describe("/resume to the transcript a fork left", () => {
    const BEFORE = "44444444-5555-4666-8777-888888888888";
    const forked = (over: Partial<ConversationMoveInput> = {}) => input({ marked: true, recordedSuccessor: SUCCESSOR, recordedForkedFrom: BEFORE, ...over });

    it("unfollows", () => {
      expect(conversationMove(forked({ claudeId: BEFORE }))).toBe("unfollow");
    });

    // Our own id is the plain unmark, which is the same state the fork left.
    it("unmarks when the fork left our own transcript", () => {
      expect(conversationMove(forked({ claudeId: OWN, recordedForkedFrom: OWN }))).toBe("unmark");
    });

    it("still marks a third conversation", () => {
      expect(conversationMove(forked({ claudeId: PICKED }))).toBe("mark");
    });

    it("still leaves the recorded successor alone", () => {
      expect(conversationMove(forked({ claudeId: SUCCESSOR }))).toBe("none");
    });

    it("does not unfollow without a mark", () => {
      expect(conversationMove(forked({ claudeId: BEFORE, marked: false }))).toBe("mark");
    });

    it.each([["fork"], ["clear"], ["startup"]])("is only a resume, not %s", (source) => {
      expect(conversationMove(forked({ source, claudeId: BEFORE }))).not.toBe("unfollow");
    });
  });

  describe("whether it is another conversation", () => {
    it.each<[string, Partial<ConversationMoveInput>, boolean]>([
      ["a /clear", { source: "clear" }, true],
      ["a /resume of another", { source: "resume", claudeId: PICKED }, true],
      ["a /resume back after a /clear", { source: "resume", claudeId: OWN, marked: true, recordedSuccessor: SUCCESSOR }, true],
      ["a fork", { source: "fork", claudeId: SUCCESSOR }, false],
      [
        "the way back to our own transcript from a fork",
        { source: "resume", claudeId: OWN, marked: true, recordedSuccessor: SUCCESSOR, recordedForkedFrom: OWN },
        false,
      ],
      [
        "the way back to another from a fork",
        { source: "resume", claudeId: PICKED, marked: true, recordedSuccessor: SUCCESSOR, recordedForkedFrom: PICKED },
        false,
      ],
      ["a compaction", { source: "compact", claudeId: OWN }, false],
      ["a spare that starts", { source: "startup", claudeId: SUCCESSOR }, false],
    ])("%s", (_what, over, expected) => {
      expect(changesConversation(input(over))).toBe(expected);
    });
  });

  // `/compact` keeps both the id and the file; anything else is not a move we know of.
  it.each([["compact"], ["startup"], ["Fork"], [undefined], [null], [""], ["CLEAR"], ["Resume"], [42], [{ source: "clear" }], [["clear"]]])(
    "does nothing on source %j",
    (source) => {
      expect(conversationMove(input({ source }))).toBe("none");
      expect(conversationMove(input({ source, marked: true, recordedSuccessor: SUCCESSOR, claudeId: OWN }))).toBe("none");
    },
  );
});
