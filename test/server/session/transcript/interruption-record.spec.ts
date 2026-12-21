// @vitest-environment node
//
// Which record is Claude Code's own "the user interrupted" marker (#4195). The real shape, measured
// over every such record in the maintainer's transcripts: a `user` record whose content is a list of
// exactly ONE text block, saying "[Request interrupted by user]" or "... for tool use]". A typed
// prompt is a plain string, or a list carrying an image.
import { describe, it, expect } from "vitest";
import { interruptionText } from "../../../../server/session/transcript/interruption-record";

const MARKER = "[Request interrupted by user]";
const FOR_TOOL = "[Request interrupted by user for tool use]";
const written = (text: unknown, over: Record<string, unknown> = {}) => ({
  type: "user",
  message: { role: "user", content: [{ type: "text", text }] },
  ...over,
});

describe("interruptionText", () => {
  it("reads both forms Claude Code writes, trimmed", () => {
    expect(interruptionText(written(MARKER))).toBe(MARKER);
    expect(interruptionText(written(FOR_TOOL))).toBe(FOR_TOOL);
    expect(interruptionText(written(`${MARKER}\n`))).toBe(MARKER);
    expect(interruptionText(written(MARKER, { isSidechain: true }))).toBe(MARKER);
  });

  it("is null for the same words typed as a prompt, which is a plain string", () => {
    expect(interruptionText({ type: "user", message: { role: "user", content: MARKER } })).toBeNull();
  });

  it("is null for the same words submitted in the marker's own shape, which carries promptSource", () => {
    [MARKER, FOR_TOOL].forEach((text) => {
      expect(interruptionText(written(text, { promptSource: "sdk" }))).toBeNull();
      expect(interruptionText(written(text, { promptSource: "typed" }))).toBeNull();
      expect(interruptionText(written(text, { promptSource: "system", isMeta: true }))).toBeNull();
    });
    expect(interruptionText(written(MARKER, { promptSource: "" }))).toBe(MARKER);
  });

  it("is null for text that only starts or ends like the marker", () => {
    expect(interruptionText(written(`${MARKER} why does this appear?`))).toBeNull();
    expect(interruptionText(written(`see ${MARKER}`))).toBeNull();
    expect(interruptionText(written("[Request interrupted by user\n]"))).toBeNull();
    expect(interruptionText(written("[Request interrupted]"))).toBeNull();
    expect(interruptionText(written("[Request interrupted by userland]"))).toBeNull();
    expect(interruptionText(written("[Request interrupted by user because I asked]"))).toBeNull();
    expect(interruptionText(written("[Request interrupted by user for tool use ]"))).toBeNull();
  });

  it("is null when the content holds anything besides the one text block", () => {
    const content = (blocks: unknown[]) => ({ type: "user", message: { role: "user", content: blocks } });
    expect(
      interruptionText(
        content([
          { type: "text", text: MARKER },
          { type: "text", text: "more" },
        ]),
      ),
    ).toBeNull();
    expect(
      interruptionText(
        content([
          { type: "image", source: {} },
          { type: "text", text: MARKER },
        ]),
      ),
    ).toBeNull();
    expect(interruptionText(content([{ type: "tool_result", tool_use_id: "t", content: MARKER }]))).toBeNull();
    expect(interruptionText(content([{ type: "other", text: MARKER }]))).toBeNull();
    expect(interruptionText(content([]))).toBeNull();
    expect(interruptionText(content([null]))).toBeNull();
    expect(interruptionText(content([{ type: "text", text: 7 }]))).toBeNull();
  });

  it("is null for any record that is not a user record with a message", () => {
    expect(interruptionText(written(MARKER, { type: "assistant" }))).toBeNull();
    expect(interruptionText(written(MARKER, { type: "api-request-blob" }))).toBeNull();
    expect(interruptionText({ type: "user" })).toBeNull();
    expect(interruptionText({ type: "user", message: null })).toBeNull();
    expect(interruptionText({ type: "user", message: { content: 42 } })).toBeNull();
    expect(
      interruptionText({ type: "attachment", attachment: { type: "queued_command", prompt: MARKER, commandMode: "prompt", origin: { kind: "human" } } }),
    ).toBeNull();
    expect(interruptionText({})).toBeNull();
  });
});
