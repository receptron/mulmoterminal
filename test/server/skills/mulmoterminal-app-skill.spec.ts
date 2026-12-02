// @vitest-environment node
// The skill's npx fallback names the first release that has `mulmoterminal app`. A release that ships
// the skill below that floor would send the fallback to a version npm cannot find.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// 15.3.0 is the last release published without `mulmoterminal app`; the tree may still carry it until
// the next release is cut.
const LAST_RELEASE_WITHOUT_APP = "15.3.0";

const parts = (version: string): number[] => version.split(".").map(Number);
const compare = (left: string, right: string): number => {
  const [a, b] = [parts(left), parts(right)];
  return a.map((value, index) => value - (b[index] ?? 0)).find((difference) => difference !== 0) ?? 0;
};

const skill = readFileSync(new URL("../../../server/skills/mulmoterminal-app/SKILL.md", import.meta.url), "utf8");
const packageVersion: unknown = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")).version;

describe("mulmoterminal-app's npx fallback", () => {
  const floor = /mulmoterminal@>=(\d+\.\d+\.\d+)/.exec(skill)?.[1];

  it("names a version floor above the last release without the command", () => {
    expect(floor).toBeDefined();
    expect(compare(floor ?? "0.0.0", LAST_RELEASE_WITHOUT_APP)).toBeGreaterThan(0);
  });

  it("is not above the version being released", () => {
    expect(typeof packageVersion).toBe("string");
    const version = String(packageVersion);
    if (version === LAST_RELEASE_WITHOUT_APP) return;
    expect(compare(floor ?? "0.0.0", version)).toBeLessThanOrEqual(0);
  });
});
