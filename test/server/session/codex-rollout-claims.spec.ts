// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { codexClaimsOf, codexRolloutsOfOthers, noteOwnCodexRollout } from "../../../server/session/codex-rollout-claims.js";
import { claimedCodexRollouts } from "../../../server/session/registry.js";

beforeEach(() => claimedCodexRollouts.clear());

it("closes one that is claimed by timing to every session, and gives it back", () => {
  codexClaimsOf("a").add("timed");
  expect([codexClaimsOf("a").has("timed"), codexClaimsOf("b").has("timed")]).toEqual([true, true]);
  expect([...codexRolloutsOfOthers("a")]).toEqual(["timed"]);
  codexClaimsOf("a").delete("timed");
  expect(claimedCodexRollouts.size).toBe(0);
});

it("keeps one known for a session's own for that session alone", () => {
  codexClaimsOf("a").add("own");
  noteOwnCodexRollout("a", "own");
  codexClaimsOf("a").delete("own");
  expect([codexClaimsOf("a").has("own"), codexClaimsOf("b").has("own")]).toEqual([false, true]);
  expect([codexRolloutsOfOthers("a").size, codexRolloutsOfOthers("b").size]).toEqual([0, 1]);
});
