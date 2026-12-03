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
// "Matches" is judged by value as Firestore judges it: calling a mismatch a match leaves a copy the
// rules then refuse every write beside, so the comparison may only ever err toward rewriting.
import { indexedRecord } from "@receptron/sharedapp/view";
import { isRecord } from "../../../common/isRecord.js";
import { indexIn } from "./indexCopy.js";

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

/** Same keys, same values. */
function sameRecord(have: Record<string, unknown> | undefined, want: Record<string, unknown>): boolean {
  if (have === undefined) return false;
  const keys = Object.keys(want);
  if (Object.keys(have).length !== keys.length) return false;
  return keys.every((key) => Object.hasOwn(have, key) && sameValue(have[key], want[key]));
}

/** Equality as Firestore compares stored values: NaN equals only NaN (JSON would call it `null`),
 *  arrays element by element, maps key by key whatever their order, and a value the SDK gives a
 *  class to (a timestamp, a reference, a geopoint) by its own `isEqual`. */
export function sameValue(left: unknown, right: unknown): boolean {
  if (Number.isNaN(left) || Number.isNaN(right)) return Number.isNaN(left) && Number.isNaN(right);
  if (left === right) return true;
  if (left instanceof Date || right instanceof Date) return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
  if (Array.isArray(left) || Array.isArray(right)) return sameList(left, right);
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
  const own = equalityOf(left);
  if (own !== undefined) return own(right);
  if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
  return sameMap(Object.entries(left), right);
}

function sameList(left: unknown, right: unknown): boolean {
  return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, at) => sameValue(item, right[at]));
}

function sameMap(entries: [string, unknown][], right: object): boolean {
  const other = new Map(Object.entries(right));
  return entries.length === other.size && entries.every(([key, value]) => other.has(key) && sameValue(value, other.get(key)));
}

/** The value's own `isEqual(other)`, bound, when it has one. */
function equalityOf(value: object): ((other: unknown) => boolean) | undefined {
  const method: unknown = Reflect.get(value, "isEqual");
  if (typeof method !== "function") return undefined;
  return (other) => Reflect.apply(method, value, [other]) === true;
}

/** The copy collections the LIVE app document pairs with a source and the next one leaves out of
 *  every pairing — an `index` taken out, or pointed at another collection. Their rows were only ever
 *  copies (the rules let nothing else write there). A collection the next declaration makes a
 *  source, or the copy of another source, is not one of them: its rows are data again, or the
 *  backfill's to rewrite. */
export function retiredCopies(live: unknown, next: unknown): string[] {
  const kept = new Set([...copiesOf(next), ...sourcesOf(next)]);
  return copiesOf(live).filter((copy) => !kept.has(copy));
}

/** Why a publish that retires a copy collection is refused before anything is written. Emptying it
 *  is an ordinary delete once the pairing is gone, and three declarations refuse even the owner's
 *  (MulmoServer's `deleteWith`): `immutable`, `sealed`, and a submit `mirror`. Left in, every attempt
 *  would fail part-way after the app document landed. */
export function retirementProblems(live: unknown, next: unknown): string[] {
  return retiredCopies(live, next).flatMap((copy) => {
    const blockers = deleteBlockersOf(next, copy);
    if (blockers.length === 0) return [];
    return [
      `collections.${copy} was an index, and this publish pairs it with nothing, so its rows — copies only — are emptied. ` +
        `It also declares ${blockers.join(", ")}, which refuses those deletes. Publish once without it, then declare it again.`,
    ];
  });
}

function deleteBlockersOf(appDoc: unknown, cid: string): string[] {
  const collection = isRecord(appDoc) && isRecord(appDoc.collections) ? appDoc.collections[cid] : undefined;
  const submit = isRecord(appDoc) && isRecord(appDoc.public) && isRecord(appDoc.public.submit) ? appDoc.public.submit[cid] : undefined;
  const blockers: string[] = [];
  if (isRecord(collection) && collection.immutable === true) blockers.push(`collections.${cid}.immutable`);
  if (isRecord(collection) && Array.isArray(collection.sealed) && collection.sealed.length > 0) blockers.push(`collections.${cid}.sealed`);
  if (isRecord(submit) && submit.mirror !== undefined) blockers.push(`public.submit.${cid}.mirror`);
  return blockers;
}

function sourcesOf(appDoc: unknown): string[] {
  if (!isRecord(appDoc) || !isRecord(appDoc.collections)) return [];
  const collections = appDoc.collections;
  return Object.keys(collections).filter((cid) => indexIn(appDoc, cid) !== "absent");
}

function copiesOf(appDoc: unknown): string[] {
  if (!isRecord(appDoc) || !isRecord(appDoc.collections)) return [];
  return Object.keys(appDoc.collections).flatMap((cid) => {
    const index = indexIn(appDoc, cid);
    return index === "absent" || index === "malformed" ? [] : [index.collection];
  });
}
