// @vitest-environment node
// The `release` key of `.mulmoterminal.json` (#4365): a block that does not validate prepares no release.
import { expect, it } from "vitest";
import { MAX_RELEASE_AFTER_DAYS, MAX_RELEASE_AFTER_PRS, RELEASE_DEFAULTS } from "../../../common/releaseSettings.js";
import { dirReleaseField, releaseSchema } from "../../../server/config/release-schema.js";

it("prepares none without the key, and takes the defaults for what is left out", () => {
  expect(dirReleaseField.parse(undefined)).toBeNull();
  expect(dirReleaseField.parse(null)).toBeNull();
  expect(dirReleaseField.parse({})).toEqual(RELEASE_DEFAULTS);
  expect(dirReleaseField.parse({ afterPrs: 3 })).toEqual({ ...RELEASE_DEFAULTS, afterPrs: 3 });
  expect(dirReleaseField.parse({ afterPrs: MAX_RELEASE_AFTER_PRS, afterDays: MAX_RELEASE_AFTER_DAYS })).not.toBeNull();
});

it.each([
  { afterPrs: 0 },
  { afterPrs: MAX_RELEASE_AFTER_PRS + 1 },
  { afterDays: 0 },
  { afterDays: MAX_RELEASE_AFTER_DAYS + 1 },
  { afterDays: 1.5 },
  { afterPRs: 3 },
  true,
  [],
])("takes %j for no block at all", (block) => {
  expect(dirReleaseField.parse(block)).toBeNull();
  expect(releaseSchema.safeParse(block).success).toBe(false);
});
