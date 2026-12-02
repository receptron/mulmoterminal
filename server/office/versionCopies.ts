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
  return DECIMAL.test(stem) ? Number(stem) : null;
}

/** The copy of version `n` among `names`; with two, the one with `preferredExtension`, else the first by name. */
export function copyOfVersion(names: readonly string[], n: number, preferredExtension: string): string | null {
  const copies = names.filter((name) => versionOfCopy(name) === n).sort((a, b) => a.localeCompare(b));
  return copies.find((name) => name === `${n}${preferredExtension}`) ?? copies[0] ?? null;
}

/** The names to remove: everything that is not a copy of a version still listed. */
export function copiesToPrune(names: readonly string[], keptVersions: ReadonlySet<number>): string[] {
  return names.filter((name) => {
    const n = versionOfCopy(name);
    return n === null || !keptVersions.has(n);
  });
}
