// Office mode's collections: the workspace's own lists, shown beside the documents on the screen
// the user starts from. Opening one goes to the Collections screen, over the office, so closing it
// comes back here.
import { ref } from "vue";
import { isRecord } from "../../common/isRecord";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { browseGotoDetail, browseGotoIndex } from "./useCollectionBrowse";

export interface OfficeCollectionRow {
  slug: string;
  title: string;
  icon: string;
}

export type OfficeCollectionsStatus = "loading" | "ready" | "failed";

// The workspace's list: no project is named, and the office is always in the workspace.
const LIST_ROUTE = "/api/collections/list";

const toRow = (entry: unknown): OfficeCollectionRow | null => {
  if (!isRecord(entry) || typeof entry.slug !== "string" || typeof entry.title !== "string") return null;
  // A feed is listed by the same endpoint; it is something subscribed to, not something made.
  if (entry.source === "feed") return null;
  return { slug: entry.slug, title: entry.title, icon: typeof entry.icon === "string" ? entry.icon : "" };
};

/** The collections a list response holds, in its order; null for a body that is not that list. */
export function officeCollectionRows(body: unknown): OfficeCollectionRow[] | null {
  if (!isRecord(body) || !Array.isArray(body.collections)) return null;
  return body.collections.map(toRow).filter((row) => row !== null);
}

/** The workspace's collections, or null when they could not be read. */
export async function readOfficeCollections(): Promise<OfficeCollectionRow[] | null> {
  try {
    const res = await fetchWithTimeout(LIST_ROUTE);
    return res.ok ? officeCollectionRows(await res.json()) : null;
  } catch {
    return null;
  }
}

export function useOfficeCollections() {
  const collections = ref<OfficeCollectionRow[]>([]);
  const status = ref<OfficeCollectionsStatus>("loading");

  async function load(): Promise<void> {
    const rows = await readOfficeCollections();
    if (rows) collections.value = rows;
    status.value = rows ? "ready" : "failed";
  }

  // The workspace's, named as null: a project left in the address by an earlier browse is not it.
  const open = (row: OfficeCollectionRow): void => browseGotoDetail("collection", row.slug, null);
  const openAll = (): void => browseGotoIndex("collection", null);

  return { collections, status, load, open, openAll };
}
