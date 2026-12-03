// What publish writes into a collection's `index` so that the rows already there have the copy the
// rules now require. No database in it: the rows in, the writes out.
//
// The rules hold every write to a source row to its copy in the same commit (MulmoServer's
// `indexOk` / `indexGone`), and they read that requirement off the app document. So the moment
// publish writes an app document declaring `index`, every row written BEFORE it — none of which has
// a copy — can no longer be updated or deleted by anybody. The same happens to every row when the
// declared fields change: each old copy now holds the wrong fields, and `indexOk` compares the
// whole copy. Publish is the one writer that can mend that in bulk: the rules let a writer of the
// source write a truthful copy on its own (`indexPut`) and drop a copy whose source is gone
// (`indexDrop`).
//
// A copy that already matches is left alone, so a re-publish that changes nothing writes nothing.
// "Matches" is judged by value, and a judgement that cannot tell two equal values apart only costs
// a write that changes nothing: the rules accept a truthful copy however often it is written.
import { indexedRecord } from "@receptron/sharedapp/view";

export interface IndexRow {
  id: string;
  data: Record<string, unknown>;
}

/** The copies to write (whole, replacing what is there) and the copies to delete. */
export interface IndexBackfill {
  put: IndexRow[];
  drop: string[];
}

export function indexBackfill(sources: readonly IndexRow[], copies: readonly IndexRow[], fields: readonly string[]): IndexBackfill {
  const held = new Map(copies.map((copy) => [copy.id, copy.data]));
  const put = sources
    .map((source) => ({ id: source.id, data: indexedRecord(source.data, fields) }))
    .filter((wanted) => !sameRecord(held.get(wanted.id), wanted.data));
  const sourceIds = new Set(sources.map((source) => source.id));
  const drop = copies.filter((copy) => !sourceIds.has(copy.id)).map((copy) => copy.id);
  return { put, drop };
}

/** Same keys, same values. A value is compared by its JSON, which is exact for everything a record
 *  holds except key order inside a map — and a false "different" only rewrites a truthful copy. */
function sameRecord(have: Record<string, unknown> | undefined, want: Record<string, unknown>): boolean {
  if (have === undefined) return false;
  const keys = Object.keys(want);
  if (Object.keys(have).length !== keys.length) return false;
  return keys.every((key) => Object.hasOwn(have, key) && JSON.stringify(have[key]) === JSON.stringify(want[key]));
}
