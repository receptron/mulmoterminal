// Which file in a document's versions directory holds which version.
//
// A copy is named by its version's number and the extension the document had when it was written
// (`3.md`). A revision can move the document to a file with another extension, so a copy is found
// and kept by its NUMBER: matched by the current extension, every earlier copy would read as a
// stray and be removed.

const DECIMAL = /^(0|[1-9]\d*)$/;

/** The version a copy holds, or null for a name that is not a copy. */
export function versionOfCopy(name: string): number | null {
  const dot = name.indexOf(".");
  const stem = dot === -1 ? name : name.slice(0, dot);
  const n = DECIMAL.test(stem) ? Number(stem) : null;
  // Past the safe range two different names would read as one version.
  return n !== null && Number.isSafeInteger(n) ? n : null;
}

/** The copy of version `n` among `names`; with two, the one with `preferredExtension`, else the first by name. */
export function copyOfVersion(names: readonly string[], n: number, preferredExtension: string): string | null {
  const copies = names.filter((name) => versionOfCopy(name) === n).sort((a, b) => a.localeCompare(b));
  return copies.find((name) => name === `${n}${preferredExtension}`) ?? copies[0] ?? null;
}

/** The names to remove: everything but the one copy `copyOfVersion` picks for each version still
 *  listed. A document that moves to another extension without changing writes its newest version
 *  again under the new name, and the old copy of that same version is the one to go. */
export function copiesToPrune(names: readonly string[], keptVersions: ReadonlySet<number>, preferredExtension: string): string[] {
  const kept = new Set([...keptVersions].map((n) => copyOfVersion(names, n, preferredExtension)));
  return names.filter((name) => !kept.has(name));
}
