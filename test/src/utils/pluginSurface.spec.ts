import { describe, it, expect } from "vitest";
import { LIGHT_CARD_SURFACE, THEMED_SURFACE, pluginSurface } from "../../../src/utils/pluginSurface";

describe("pluginSurface", () => {
  it("gives a plugin that follows the appearance the theme's text colour and no background of its own", () => {
    expect(pluginSurface(true)).toEqual({ background: null, color: "var(--text)" });
  });

  it("keeps the light card for a plugin authored for MulmoClaude's light surface", () => {
    expect(pluginSurface(false)).toEqual({ background: "#ffffff", color: "#111827" });
  });

  it("treats an unset prop as the light card, since only a declared plugin draws its own surface", () => {
    expect(pluginSurface(undefined)).toBe(LIGHT_CARD_SURFACE);
  });

  it("always sets a text colour, so nothing inherits the browser's black into the shadow root", () => {
    [true, false, undefined].forEach((follows) => {
      expect(pluginSurface(follows).color).not.toBe("");
    });
  });

  it("names the same token the host's text-fg utility resolves to", () => {
    expect(THEMED_SURFACE.color).toBe("var(--text)");
  });
});
