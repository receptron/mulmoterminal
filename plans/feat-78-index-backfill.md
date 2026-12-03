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

A publish that changes nothing writes no copy. A run that stops inside the step leaves some rows
without a copy, and those rows refuse updates and deletes until the next publish finishes the job.

## Not in this PR

- **A copy schema that requires a field the index does not carry.** Publish's record scan reads
  the copy rows against the copy's schema. A copy holds only the indexed fields, so such a schema
  refuses the next publish, and no edit to those rows can satisfy it. This already applies to the
  copies submissions write (step 4a). It belongs in the publish gate, as a separate PR.
- **Renaming the copy collection.** The old copy collection loses its `indexOf` and its rows stay
  behind.
