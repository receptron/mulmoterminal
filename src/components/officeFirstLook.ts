// Where the office opens for someone who did not ask for a place: by what they already have.

export type OfficeFirstPlace = "documents" | "collections" | "chat";

/** Each count is null when its list could not be read. A list with something in it decides, the
 *  documents first. Otherwise two lists known to be empty open the documents, whose examples are
 *  drawn large; when either could not be read, nothing is known to be empty and the chat stays. */
export function firstOfficePlace(documents: number | null, collections: number | null): OfficeFirstPlace {
  if ((documents ?? 0) > 0) return "documents";
  if ((collections ?? 0) > 0) return "collections";
  return documents === 0 && collections === 0 ? "documents" : "chat";
}
