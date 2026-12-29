// The one place the `cockpitStove` setting is defined (#4387): one burner per project above the cockpit
// roster.
//
// A top-level key of its own, for the reason common/cockpitCompact.ts gives.

/** ON unless the config says otherwise: it shows only once sessions of two projects are open. */
export const COCKPIT_STOVE_DEFAULT = true;

// The key stays a literal on both sides, for the reason common/showLoadAverage.ts gives.

/** Anything that is not a boolean is "unconfigured". */
export const sanitizeCockpitStove = (input: unknown): boolean => (typeof input === "boolean" ? input : COCKPIT_STOVE_DEFAULT);
