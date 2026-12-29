// The one place the `cockpitIdleOneLine` setting is defined (#4387): a cockpit-roster row whose session
// is idle is cut to its header bar, which names the session where it otherwise shows the directory.
//
// A top-level key of its own, for the reason common/cockpitCompact.ts gives.

/** OFF unless the config says otherwise: an idle row's memo and last reply are worth reading to some. */
export const COCKPIT_IDLE_ONE_LINE_DEFAULT = false;

// The key stays a literal on both sides, for the reason common/showLoadAverage.ts gives.

/** Anything that is not a boolean is "unconfigured". */
export const sanitizeCockpitIdleOneLine = (input: unknown): boolean => (typeof input === "boolean" ? input : COCKPIT_IDLE_ONE_LINE_DEFAULT);
