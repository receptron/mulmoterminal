// @vitest-environment node
import { describe, it, expect } from "vitest";
import { currentTranscriptId, forkIsPending, promptHistoryId } from "../../../../server/session/transcript/current-transcript.js";

const OWN = "11111111-2222-4333-8444-555555555555";
const SUCCESSOR = "22222222-3333-4444-8555-666666666666";

describe("currentTranscriptId", () => {
  it("reads the session's own transcript when it never moved", () => {
    expect(currentTranscriptId(OWN, { cleared: false, successor: undefined })).toBe(OWN);
  });

  // A successor without the mark is stale memory, not a move.
  it("ignores a successor when the session is not marked", () => {
    expect(currentTranscriptId(OWN, { cleared: false, successor: SUCCESSOR })).toBe(OWN);
  });

  it("reads the successor of a session that moved", () => {
    expect(currentTranscriptId(OWN, { cleared: true, successor: SUCCESSOR })).toBe(SUCCESSOR);
  });

  // Never the frozen file: a move with nowhere recorded reads as nothing.
  it.each([[undefined], [""]])("reads nothing for a moved session with successor %j", (successor) => {
    expect(currentTranscriptId(OWN, { cleared: true, successor })).toBeNull();
  });
});

// A ← fork's transcript is metadata only until its first turn (#3860).
describe("a fork that is still empty", () => {
  const BEFORE = "33333333-4444-4555-8666-777777777777";
  const fork = (hasConversation: boolean) => ({ cleared: true, successor: SUCCESSOR, forkedFrom: BEFORE, successorHasConversation: () => hasConversation });

  it("reads the transcript the fork left", () => {
    expect(currentTranscriptId(OWN, fork(false))).toBe(BEFORE);
    expect(forkIsPending(fork(false))).toBe(true);
  });

  it("reads the fork once it holds the conversation", () => {
    expect(currentTranscriptId(OWN, fork(true))).toBe(SUCCESSOR);
    expect(forkIsPending(fork(true))).toBe(false);
  });

  // A /clear or /resume mark has no forkedFrom, and must not cost a read of its successor.
  it("never asks about a mark that is not a fork", () => {
    let asked = 0;
    const check = () => {
      asked += 1;
      return false;
    };
    expect(currentTranscriptId(OWN, { cleared: true, successor: SUCCESSOR, successorHasConversation: check })).toBe(SUCCESSOR);
    expect(currentTranscriptId(OWN, { cleared: false, successor: SUCCESSOR, forkedFrom: BEFORE, successorHasConversation: check })).toBe(OWN);
    expect(currentTranscriptId(OWN, { cleared: true, successor: undefined, forkedFrom: BEFORE, successorHasConversation: check })).toBeNull();
    expect(asked).toBe(0);
  });

  // No way to look (a mark with no cwd): follow the fork, as before #3860.
  it("follows the fork when there is no check", () => {
    expect(currentTranscriptId(OWN, { cleared: true, successor: SUCCESSOR, forkedFrom: BEFORE })).toBe(SUCCESSOR);
    expect(currentTranscriptId(OWN, { cleared: true, successor: SUCCESSOR, forkedFrom: "", successorHasConversation: () => false })).toBe(SUCCESSOR);
  });

  it("can return to our own transcript", () => {
    expect(currentTranscriptId(OWN, { ...fork(false), forkedFrom: OWN })).toBe(OWN);
  });
});

describe("promptHistoryId", () => {
  const BEFORE = "33333333-4444-4555-8666-777777777777";
  const OTHER = "44444444-5555-4666-8777-888888888888";
  const fork = (hasConversation: boolean) => ({ cleared: true, successor: SUCCESSOR, forkedFrom: BEFORE, successorHasConversation: () => hasConversation });

  it("reads the id hooks reported, else the mark's", () => {
    expect(promptHistoryId(OTHER, { cleared: true, successor: SUCCESSOR })).toBe(OTHER);
    expect(promptHistoryId(undefined, { cleared: true, successor: SUCCESSOR })).toBe(SUCCESSOR);
    expect(promptHistoryId(undefined, { cleared: false, successor: undefined })).toBeUndefined();
  });

  it("reads the pre-fork id while the reported one is the empty fork", () => {
    expect(promptHistoryId(SUCCESSOR, fork(false))).toBe(BEFORE);
    expect(promptHistoryId(undefined, fork(false))).toBe(BEFORE);
  });

  it("reads the fork once it holds the conversation", () => {
    expect(promptHistoryId(SUCCESSOR, fork(true))).toBe(SUCCESSOR);
  });

  // A hook from some other process (the bg-spare) is not the fork, and is not redirected.
  it("leaves an id that is not the fork alone", () => {
    expect(promptHistoryId(OTHER, fork(false))).toBe(OTHER);
  });
});
