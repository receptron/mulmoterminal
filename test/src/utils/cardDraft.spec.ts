import { describe, it, expect } from "vitest";
import { draftHandlerFor } from "../../../src/utils/cardDraft";

const DOCUMENTS: ReadonlySet<string> = new Set(["presentDocument"]);
const handler = (): boolean => true;

describe("draftHandlerFor", () => {
  it("gives a drafting card the handler", () => {
    expect(draftHandlerFor("presentDocument", DOCUMENTS, handler)).toBe(handler);
  });

  it("gives any other card nothing, so its Chat button stays hidden", () => {
    ["presentSpreadsheet", "presentHtml", "", "presentdocument", "presentDocument "].forEach((toolName) =>
      expect(draftHandlerFor(toolName, DOCUMENTS, handler)).toBeUndefined(),
    );
  });

  it("gives nothing when the cell takes no input, whatever the card", () => {
    expect(draftHandlerFor("presentDocument", DOCUMENTS, undefined)).toBeUndefined();
  });

  it("gives nothing when no tool may draft", () => {
    expect(draftHandlerFor("presentDocument", new Set(), handler)).toBeUndefined();
  });
});
