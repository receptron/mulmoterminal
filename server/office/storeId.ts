import path from "node:path";

// A document's id names its directory in the store, so it must be one plain path component: nothing
// that climbs out (`..`), stays put (`.`), or crosses a separator on any platform.
export function isStoreId(id: string): boolean {
  return id.length > 0 && id !== "." && id !== ".." && !/[/\\]/.test(id) && !id.includes("\0");
}

/** The directory a document is kept in under the store's `root`; refuses an id that is not one. */
export function storeDir(root: string, id: string): string {
  if (!isStoreId(id)) throw new Error(`[office] not a document id: ${JSON.stringify(id)}`);
  return path.join(root, id);
}
