// @vitest-environment node
// What GitHub says of a repository's releases (#4365).
import { expect, it } from "vitest";
import { parseReleaseFacts } from "../../../server/release/release-facts.js";

const at = (day: number): string => `2026-01-${String(day).padStart(2, "0")}T00:00:00Z`;
const ms = (day: number): number => Date.parse(at(day));
const commit = (oid: string, day: number) => ({ oid, committedDate: at(day) });
const pr = (day: number, oid: string, baseRefName = "main") => ({ mergedAt: at(day), baseRefName, mergeCommit: { oid } });
const answer = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    data: {
      repository: {
        viewerPermission: "WRITE",
        defaultBranchRef: { name: "main" },
        tags: { nodes: [{ name: "1.0.0", target: commit("a", 1) }] },
        releases: { nodes: [{ isPrerelease: false, publishedAt: at(2) }] },
        merged: { nodes: [] },
        prep: { nodes: [] },
        ...over,
      },
    },
  });

it.each([
  ["llm_agents.2.1.0", true],
  ["1.2.3", true],
  ["v1.2.3", true],
  ["@scope/name@10.20.30", true],
  ["1.2.3-beta.1", false],
  ["nightly", false],
  ["1.2", false],
  ["1.2.3.4", false],
])("takes the tag %s for a version: %s", (name, isVersion) => {
  expect(parseReleaseFacts(answer({ tags: { nodes: [{ name, target: commit("a", 3) }] } }))?.tag).toEqual(isVersion ? { name, atMs: ms(3) } : null);
});

it("goes by the newest tag, also when that is annotated", () => {
  const tags = [
    { name: "1.0.0", target: commit("a", 1) },
    { name: "1.1.0", target: { oid: "t", target: commit("b", 5) } },
    { name: "1.0.1", target: commit("c", 3) },
  ];
  expect(parseReleaseFacts(answer({ tags: { nodes: tags } }))?.tag).toEqual({ name: "1.1.0", atMs: ms(5) });
});

it("counts what was merged into the default branch, without the merge that was tagged", () => {
  const merged = [pr(1, "a"), pr(4, "b"), pr(5, "c", "develop"), pr(6, "d")];
  expect(parseReleaseFacts(answer({ merged: { nodes: merged } }))?.mergedAtMs).toEqual([ms(4), ms(6)]);
});

it("takes neither a draft nor a pre-release for a release", () => {
  const releases = [
    { isPrerelease: false, publishedAt: null },
    { isPrerelease: true, publishedAt: at(9) },
    { isPrerelease: false, publishedAt: at(4) },
  ];
  expect(parseReleaseFacts(answer({ releases: { nodes: releases } }))?.publishedAtMs).toBe(ms(4));
  expect(parseReleaseFacts(answer({ releases: { nodes: [] } }))?.publishedAtMs).toBeNull();
});

it("leaves out a pull request from a fork", () => {
  const prep = [
    { state: "OPEN", createdAt: at(9), isCrossRepository: true },
    { state: "CLOSED", createdAt: at(8), closedAt: at(9), isCrossRepository: false },
  ];
  expect(parseReleaseFacts(answer({ prep: { nodes: prep } }))?.prep).toEqual({ state: "CLOSED", createdAtMs: ms(8), closedAtMs: ms(9) });
  expect(parseReleaseFacts(answer({ prep: { nodes: prep.slice(0, 1) } }))?.prep).toBeNull();
});

it.each([
  ["ADMIN", true],
  ["MAINTAIN", true],
  ["WRITE", true],
  ["TRIAGE", false],
  ["READ", false],
  [null, false],
])("with the permission %s may push: %s", (viewerPermission, mayPush) => {
  expect(parseReleaseFacts(answer({ viewerPermission }))?.mayPush).toBe(mayPush);
});

it.each(["", "[]", '{"data":{"repository":null}}', answer({ merged: null }), answer({ prep: undefined }), answer({ defaultBranchRef: null })])(
  "does not guess from %s",
  (stdout) => expect(parseReleaseFacts(stdout)).toBeNull(),
);
