# feat: publish brings every declared `index` up to date (receptron/sharedapp#78, step 4b)

Step 4a (#3807) makes every write send the copy beside the row. That leaves the rows that were
there before: the moment publish writes an app document declaring `index`, the rules
(`indexOk` / `indexGone`) hold every update and delete of a source row to a matching copy, and a
row written before the declaration has none. The same happens to every row when the declared
fields change, because `indexOk` compares the whole copy.

## What publish does now

After the app document is written, one step per declared index:

- lists the source rows and the copies;
- writes each copy that is missing or does not match (`indexBackfill`: same keys, same values);
- deletes each copy whose source row is gone.

It runs after the app document because the rules accept a copy written on its own only once the app
document pairs it with its source (`indexPaired`), and only from a writer of the source
(`isWriter`). The publisher is the owner.

Matching is decided by value, the way Firestore compares values: NaN equals only NaN, maps are
compared by their contents in any order, and SDK values use their own `isEqual`. A copy that
already matches is left alone, so a publish that changes nothing writes no copy.

**A copy collection the live app document pairs and the new one doesn't** (the index was removed or
pointed at another collection) is emptied after the app document write. Before that point the
rules refuse the delete (`indexDrop` lets a paired copy go only with its source); after it, the rows
are ordinary rows. They were only ever copies, so the originals stay in the source.
A collection the new declaration makes a source, or the copy of another source, is not emptied:
its rows are data again, or the backfill rewrites them. If the new declaration puts something on the old copy collection that refuses even the owner's
delete (`immutable`, `sealed`, or a submit `mirror`, the same three as MulmoServer's `deleteWith`),
publish refuses before writing anything. The author publishes once without it, then adds it back.
Anything else, `publishField` for example, is emptied in the same publish.

The writes inside one step run together, and the step waits for all of them before reporting how
many were refused and how many landed. A source row that isn't a record stops the step, so its copy
is not deleted by mistake as an orphan. A run that stops inside the step leaves some rows
without a copy, and those rows refuse updates and deletes until the next publish finishes the job.

## Not in this PR

- **A copy schema that requires a field the index does not carry.** Publish's record scan reads
  the copy rows against the copy's schema. A copy holds only the indexed fields, so such a schema
  refuses the next publish, and no edit to those rows can satisfy it. This already applies to the
  copies submissions write (step 4a). It belongs in the publish gate, as a separate PR.
