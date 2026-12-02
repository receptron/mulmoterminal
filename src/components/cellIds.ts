// Every cell's id: made once with the cell and kept with the stored grid, so it names the same cell
// however the grid numbers its cells. A grid read back from storage is not trusted to hold good
// ones — an older grid has none, and a hand-edited one can repeat one — so an id is kept only when
// it is a UUID no earlier cell in the same grid already holds, and replaced otherwise.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID_RE.test(s);

export const newCellId = (): string => crypto.randomUUID();

/** The id each stored cell keeps, in order: its own when it is a UUID not taken by an earlier one,
 *  else a new one from `make`. */
export function storedCellIds(stored: readonly unknown[], make: () => string = newCellId): string[] {
  const taken = new Set<string>();
  return stored.map((candidate) => {
    const id = isUuid(candidate) && !taken.has(candidate) ? candidate : make();
    taken.add(id);
    return id;
  });
}
