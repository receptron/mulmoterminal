# Take a document off MulmoOffice's list (#3697)

One of the items left on #3697: a document cannot be removed from the list it is shown in.

## What removing means

The list is MulmoOffice's record of a document: `~/.mulmoterminal/office-documents/<id>/`, holding
`doc.json` and the copies of its versions. The file the user sees is somewhere else, in the
workspace, where the tool that made it wrote it.

Removing takes the document **off the list**: its directory goes (record and version copies), and
**the file in the workspace stays**. Deleting the user's file is a different, irreversible act, and
the item asked for the list. The confirmation says both halves: the file stays, the saved versions
are deleted.

Afterwards the document is simply not known: a save of the file from a pane records nothing, and
the conversations about it are told nothing more. If an agent presents the same file again, it is
a new document, with one version.

## Pieces

- `DocumentStore.remove(id)`: only an id the store itself listed becomes a directory to remove, so
  an id that names a path (`..`, `../x`) removes nothing. And the store lists a record only in the
  directory named by its own id: a `doc.json` whose id says `../elsewhere` would otherwise make the
  removal reach outside the store (codex round 1 on #3794). Every path the store makes from an id
  goes through `storeDir` (`server/office/storeId.ts`), which refuses an id that is not one plain
  directory name, so a save given such an id writes nothing either (codex round 2).
- `OfficeDocuments.remove(id)`: this workspace's documents only, as `open` is, and **queued** with
  every other change. A save already on its way is written first and cannot bring the record back
  after it (a spec runs the two together; without the queue it fails).
- `DELETE /api/office/documents/:id`: the same origin check as the other writes; 404 for a
  document that is not there.
- The list: a button at the end of each row, asking first (the browser's dialog, injectable for
  tests). A document the server no longer has (404) is dropped from the list as removed.

## Not here

The "previous version" control, still open on #3697.
