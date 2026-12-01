// When a session's activity last changed, as the server stamped it (`Activity.at`), read off an
// untrusted body. Null when absent: a server from before the field, or a session never changed.
export const changedAtOf = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
