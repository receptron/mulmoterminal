// The URLs a terminal links, as xterm's WebLinksAddon finds them (its `strictUrlRegex`), so a URL
// joined across rows here ends exactly where the addon's would on one row: no closing bracket,
// quote or sentence punctuation at the end.
export const TERMINAL_URL = /(https?|HTTPS?):\/{2}[^\s"'!*(){}|\\^<>`]*[^\s"':,.!?{}|\\^~[\]`()<>]/;
// The characters a URL's body may hold: what a row can end on, or start with, inside one.
export const URL_BODY_CHARS = "[^\\s\"'!*(){}|\\\\^<>`]+";
