# feat: write the `index` copy beside every write (receptron/sharedapp#78, step 4)

A collection may declare a lighter copy of itself: `collections[src].index = { collection, fields }`
with `collections[copy].indexOf = src`. MulmoServer's rules (#369) hold every write to the source
to the copy in the SAME commit: a create or a replace leaves a copy at the same id that matches the
declared fields, and a delete takes the copy with it. A write that leaves the copy behind is
refused with a bare permission error.

What goes into the copy is the package's answer (`@receptron/sharedapp/view` 0.49):
`indexedRecord` for a new row, and `JudgedIntent.index` for an intent (the copy's removal, or an
update of the indexed fields that move).

## This PR: every write path pairs the copy

- **Submissions** (`commitPlannedWrite`): a plan carrying `index` takes the paired shapes (batch for
  a submitter who may not read, transaction for one who may), and the counted transaction stages it
  beside the seat step. `submitSpecOf` reads `index` off the published submit declaration.
- **Intents** (`commitIntent`): the copy's half goes in the same batch, field by `FieldPath`.
- **The author's preview**: the written record remembers its copy, and undo deletes both.
- **The roster's own edits** (`sharedCollections.ts`): core's adapter knows nothing of `index`, so
  `indexedDocs` sends a create, a replace and a delete into an indexed collection as the pair, read
  off the app document as `capacity` is. A writer with a role on that collection alone cannot open
  the app document, so the declaration is read off the collection's schema document instead, which
  publish writes it onto from `@receptron/sharedapp` 0.50 (receptron/sharedapp#138). A schema
  document published before that carries no `index`, so that writer's writes are refused until the
  app is published again with a host on 0.50.

## Next PR: publish backfills

Declaring `index` on a collection that already holds rows leaves those rows without a copy, and
the rules then refuse every update and delete of them. Publish has to write the missing copies (an
owner's truthful copy write is allowed: `indexPut`'s writer branch) and remove orphans, before or
with the declaration. Until that lands, an app should declare `index` only on a collection with no
rows yet.
