// When MulmoTerminal prepares a repository's next release by itself (#4365), declared under `release` in its
// `.mulmoterminal.json`. Without the key it never does.
/** Twice as many have to fit, with room to spare, into the 100 merges that are read at once. */
export const MAX_RELEASE_AFTER_PRS = 40;
export const MAX_RELEASE_AFTER_DAYS = 365;

export interface ReleaseSettings {
  /** Merged pull requests since the last release that are enough for the next. */
  afterPrs: number;
  /** Days since the last release after which a single one is enough. */
  afterDays: number;
}

/** What an omitted field means. */
export const RELEASE_DEFAULTS: ReleaseSettings = { afterPrs: 20, afterDays: 14 };

/** The settings in one line, for the Settings preview. */
export const releaseSummary = ({ afterPrs, afterDays }: ReleaseSettings): string =>
  `prepared after ${afterPrs} merged PRs, or ${afterDays} days with at least one`;
