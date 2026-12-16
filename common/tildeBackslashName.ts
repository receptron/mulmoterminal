// On POSIX a `\` is part of a name, so `~\.\a.md` is ONE entry. Folding its `\` to `/` turns it into
// `~/a.md`, which the server reads from the home directory (#4092). A path with such a segment
// anywhere keeps its backslashes; the browser's link helpers and the server's Markdown image
// rewrite both ask this before folding.

const TILDE_NAME = /^~\\/;

/** Whether any `/`-separated segment of `path` is a name starting `~\`. */
export const hasTildeBackslashSegment = (path: string): boolean => path.split("/").some((segment) => TILDE_NAME.test(segment));
