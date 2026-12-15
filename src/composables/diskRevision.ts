// What the version route says about the file on disk (#4059). Its hash when it read the file; over the
// edit cap it answers 413 without reading, with a revision from the file's stat instead — so a video or
// page too large to hash still shows as rewritten. A server that sends no revision (an older remote
// host) gives null, which compares equal to the null a file with no version was opened with.
// `undefined` is "no answer": a failure, which changes nothing.
const TOO_LARGE = 413;

export function diskRevision(answer: { ok: boolean; status: number }, data: Record<string, unknown>): string | null | undefined {
  const { ok } = answer;
  if (!ok && answer.status !== TOO_LARGE) return undefined;
  const value = ok ? data.version : data.revision;
  return typeof value === "string" ? value : null;
}
