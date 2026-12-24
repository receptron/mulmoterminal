// @vitest-environment node
import { expect, it } from "vitest";
import { cloneToWorkIn } from "../../../server/git/clone-to-work-in.js";

it.each<[string, string | null, { repo: string | null } | null, string | null]>([
  ["is still the repository's, in any case", "/clone", { repo: "O/R" }, "/clone"],
  ["is another repository's by now", "/clone", { repo: "o/other" }, null],
  ["names no repository any more", "/clone", { repo: null }, null],
  ["has no origin any more", "/clone", null, null],
  ["is not there", null, { repo: "o/r" }, null],
])("works in the clone only while it %s", async (_what, dir, origin, chosen) => {
  expect(
    await cloneToWorkIn(
      async () => dir,
      async () => origin,
    )("o/r"),
  ).toBe(chosen);
});
