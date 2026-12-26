// The `release` key of `.mulmoterminal.json` (#4365).
import { z } from "zod";
import { MAX_RELEASE_AFTER_DAYS, MAX_RELEASE_AFTER_PRS, RELEASE_DEFAULTS, type ReleaseSettings } from "../../common/releaseSettings.js";

// Strict: a misspelt field would otherwise be dropped and its default taken.
export const releaseSchema = z
  .object({
    afterPrs: z.number().int().min(1).max(MAX_RELEASE_AFTER_PRS).optional(),
    afterDays: z.number().int().min(1).max(MAX_RELEASE_AFTER_DAYS).optional(),
  })
  .strict();

/** All or nothing: a block that does not validate prepares no release. */
export const dirReleaseField = releaseSchema
  .transform((declared): ReleaseSettings => ({
    afterPrs: declared.afterPrs ?? RELEASE_DEFAULTS.afterPrs,
    afterDays: declared.afterDays ?? RELEASE_DEFAULTS.afterDays,
  }))
  .nullable()
  .catch(null);
