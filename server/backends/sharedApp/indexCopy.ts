// A collection's `index`, read off the app document — the rules' own source — or, for a writer who
// may not open that, off the collection's schema document, where publish puts the same declaration.
// No database in it.
//
// The deployed rules hold every write to a collection that declares `collections[cid].index` to its
// copy in the SAME commit: a create or a replace must leave the copy at the same id matching the
// declared fields, and a delete must take the copy with it. This answers the first question a
// writer asks — does this collection carry a copy, and of which fields — so the commits beside it
// hold nothing but the SDK calls. What goes INTO the copy is the package's answer (`indexedRecord`).
import { projectedIndexOf } from "@receptron/sharedapp/view";
import type { ProjectedIndex } from "@receptron/sharedapp";
import { isRecord } from "../../../common/isRecord.js";

/** A declared copy, `"absent"` for none, or `"malformed"` for one the rules cannot satisfy. */
export type DeclaredIndex = ProjectedIndex | "absent" | "malformed";

/** The copy `cid` declares, `"absent"` for a collection that has none, or `"malformed"` for a
 *  declaration the rules cannot satisfy — every write there is refused, so writing anyway would only
 *  collect that. */
export function indexIn(appDoc: unknown, cid: string): DeclaredIndex {
  if (!isRecord(appDoc) || !isRecord(appDoc.collections)) return "absent";
  const config = Object.hasOwn(appDoc.collections, cid) ? appDoc.collections[cid] : undefined;
  return indexOf(config);
}

/** The same answer, from the collection's schema document (`apps/{aid}/collections/{cid}`). A
 *  document published before it carried `index` answers `"absent"`, and the rules refuse the write
 *  until the app is published again. */
export const indexOnSchema = (schemaDoc: unknown): DeclaredIndex => indexOf(schemaDoc);

function indexOf(holder: unknown): DeclaredIndex {
  if (!isRecord(holder) || !Object.hasOwn(holder, "index")) return "absent";
  return projectedIndexOf(holder.index) ?? "malformed";
}

/** What `indexIn`'s `"malformed"` means, said to whoever was about to write. */
export const malformedIndex = (cid: string): string =>
  `'${cid}' declares an index the rules cannot keep in step, so they refuse every write to it. Fix collections.${cid}.index in app.json and publish again.`;
