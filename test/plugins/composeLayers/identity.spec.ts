import { describe, it, expect } from "vitest";
import { buildComposeResult } from "../../../plugins/composeLayers/execute";
import { compositionIdentity } from "../../../plugins/composeLayers/identity";

describe("compositionIdentity", () => {
  it("is the title, so a later call with the same title replaces the card, and another title does not", () => {
    const first = compositionIdentity(buildComposeResult({ title: "Poster", layers: [] }));
    expect(first).toBe("Poster");
    expect(compositionIdentity(buildComposeResult({ title: "Poster", width: 10, layers: [{ kind: "fill" }] }))).toBe(first);
    expect(compositionIdentity(buildComposeResult({ title: "Banner", layers: [] }))).not.toBe(first);
  });

  it("gives an untitled document none, so it stands alone", () => {
    expect(compositionIdentity(buildComposeResult({ layers: [] }))).toBeNull();
    expect(compositionIdentity(buildComposeResult({ title: "   ", layers: [] }))).toBeNull();
  });
});
