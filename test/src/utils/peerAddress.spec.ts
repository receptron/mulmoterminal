// What the peer chip copies: the session's name, labelled so a pasted-into chat reads it as an address (#4021).
import { describe, it, expect } from "vitest";
import { peerAddressText } from "../../../src/utils/peerAddress";

const quotedNameIn = (text: string): string => {
  const match = /^the Claude Code session named (".*") \(reach it with SendMessage\)$/su.exec(text);
  if (match === null) throw new Error(`not an address: ${text}`);
  const parsed: unknown = JSON.parse(match[1]);
  if (typeof parsed !== "string") throw new Error(`quoted part is not a string: ${match[1]}`);
  return parsed;
};

describe("peerAddressText", () => {
  it("labels a folder-style name", () => {
    expect(peerAddressText("myrepo-8b")).toBe('the Claude Code session named "myrepo-8b" (reach it with SendMessage)');
  });

  it("labels a chat title that would otherwise read as prose", () => {
    expect(peerAddressText("1234 draft tasks")).toBe('the Claude Code session named "1234 draft tasks" (reach it with SendMessage)');
  });

  it("keeps non-ASCII names as they are", () => {
    expect(peerAddressText("スプレッドシートのユニットテスト拡充")).toBe(
      'the Claude Code session named "スプレッドシートのユニットテスト拡充" (reach it with SendMessage)',
    );
  });

  const awkwardNames = ['say "hi"', "back\\slash", 'ends with "', "a) (reach it with SendMessage", " ", "x\u2028y", "x\u2029y", "x".repeat(128)];
  it.each(awkwardNames)("quotes %j so the exact name can be read back out", (name) => {
    expect(quotedNameIn(peerAddressText(name))).toBe(name);
  });
});
