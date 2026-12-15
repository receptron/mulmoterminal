// @vitest-environment node
import { describe, it, expect } from "vitest";
import { STAT_REVISION_PREFIX, statRevision, statStamp } from "../../../server/files/statRevision";

const stat = (mtimeNs: bigint, size: bigint, ino: bigint) => ({ mtimeNs, size, ino });

describe("statRevision", () => {
  it("is the stamp behind a prefix no content hash starts with", () => {
    expect(statRevision(stat(5n, 3000000n, 9n))).toBe(`${STAT_REVISION_PREFIX}${statStamp(stat(5n, 3000000n, 9n))}`);
    expect(statRevision(stat(5n, 3000000n, 9n))).toBe("s:5:3000000:9");
  });

  // Each field alone must move it: a same-size rewrite in place changes only the time, and an atomic
  // rename of a same-size file inside one timestamp tick changes only the identity.
  it.each([
    ["the time", stat(6n, 3000000n, 9n)],
    ["the size", stat(5n, 3000001n, 9n)],
    ["the file identity", stat(5n, 3000000n, 10n)],
  ])("changes with %s alone", (_label, other) => {
    expect(statRevision(other)).not.toBe(statRevision(stat(5n, 3000000n, 9n)));
  });
});
