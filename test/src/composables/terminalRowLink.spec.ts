import { describe, expect, it } from "vitest";
import { drawnRowLink } from "../../../src/composables/terminalRowLink";

const LINK = { text: "https://x.io/a", start: { row: 1, x: 3 }, end: { row: 2, x: 5 } };

describe("drawnRowLink", () => {
  it("places the link from the buffer line of its first row, underlined and with a pointer", () => {
    expect(drawnRowLink(LINK, 10)).toEqual({
      text: LINK.text,
      range: { start: { x: 3, y: 11 }, end: { x: 5, y: 12 } },
      decorations: { pointerCursor: true, underline: true },
    });
  });

  it("gives every link its own decorations", () => {
    expect(drawnRowLink(LINK, 10).decorations).not.toBe(drawnRowLink(LINK, 10).decorations);
  });
});
