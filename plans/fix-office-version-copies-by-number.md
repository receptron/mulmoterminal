# fix: MulmoOffice finds and keeps a version's copy by its number, whatever its extension (#3697, one of four)

## What happened

A document's version copies live in `<store>/<id>/versions/<n><ext>`, where `<ext>` is the extension
the document's file had when the copy was written. Reading a copy and pruning copies both rebuilt
the name from the document's CURRENT extension. A revision the same conversation presents as a new
file moves the document to that file (`documents.ts`, `create`), and that file's extension can
differ. From then on every earlier copy read as missing, and the next save deleted them all. The
spec "keeps the copies of earlier versions when a revision moves the document to a file of another
extension" reproduced it on `main`: only the newest copy was left.

## Change

- `server/office/versionCopies.ts` (pure): which name holds which version (`versionOfCopy`), the
  copy of one version (`copyOfVersion`, preferring the current extension, else the first by name),
  and what to prune (`copiesToPrune`: everything but that one copy of each listed version). A
  version CAN have two copies: a move to another extension without a content change writes the
  newest version again under the new name, and the old copy of it is then pruned. A number past the
  safe-integer range is not read as a version, since two names would alias.
- `documentStore.ts`: `readVersion` returns the copy's path with its text, found by number;
  `versionFile` is gone, since a path computed without looking was the bug. Pruning goes by number.
  New copies are still written as `<n><current ext>`, so what is on disk does not change.
- `documents.ts`: the "previous version" path told to a conversation comes from the copy that was
  read.

The other three findings in #3697 are not in this change.

## Tests

- `test/server/office/versionCopies.spec.ts`: names that are copies and names that are not
  (leading zeros, signs, exponents, stray files), the preference between two copies, pruning.
- `test/server/office/documents.spec.ts`: the reproduction above, through the real store, including
  the path told to a conversation opened from the document.
