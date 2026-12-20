// Where the office opens for someone who did not ask for a place: by what they already have.

export type OfficeFirstPlace = "documents" | "collections" | "chat";

/** Each count is null when its list could not be read. Two lists known to be empty open the
 *  documents, whose examples are drawn large; a list that could not be read is not known to be
 *  empty, so it leaves the reader in the chat. */
export function firstOfficePlace(documents: number | null, collections: number | null): OfficeFirstPlace {
  if ((documents ?? 0) > 0) return "documents";
  if ((collections ?? 0) > 0) return "collections";
  return documents === 0 && collections === 0 ? "documents" : "chat";
}
