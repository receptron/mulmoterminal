import { describe, it, expect } from "vitest";
import { isCreateDirRefusal, MISSING_DIR_MODES, sanitizeMissingDir } from "../../common/missingDir";

describe("missingDir", () => {
  it("keeps every mode and reads anything else as ask", () => {
    expect(MISSING_DIR_MODES.map(sanitizeMissingDir)).toEqual([...MISSING_DIR_MODES]);
    expect([undefined, null, "", "mkdir", true, ["create"]].map(sanitizeMissingDir)).toEqual(Array(6).fill("ask"));
  });

  it("takes only a known reason with its detail as the route's refusal", () => {
    expect(isCreateDirRefusal({ reason: "git-init", detail: "x" })).toBe(true);
    [null, {}, { reason: "git-init" }, { reason: "other", detail: "x" }, "mkdir"].forEach((body) => expect(isCreateDirRefusal(body)).toBe(false));
  });
});
