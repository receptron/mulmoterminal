# Go back to an earlier version of a MulmoOffice document (#3697)

The last item left on #3697: the "previous version" control, removed from #3687 until it was
designed. The design chosen: **a Versions list under each document, and putting one back**.

## What the user sees

- Each row of the Documents screen gets a Versions button (`history`), between opening the
  document and taking it off the list. It opens the list under the row, closes it again.
- The list is the versions kept (the newest `MAX_VERSIONS`), newest first: number, when, and
  whether you or the agent made it. The newest says "current"; every other one has Restore.
- Restore writes that version back to the file and says so ("Version N is back in the file, as the
  newest version."). The list is read again, so the row's time and the list show it.

## What restoring does

1. What the file holds now is recorded first (as `open` does, the author found by `finder`), so a
   change nobody had seen yet becomes a version before it is written over. A file that is there but
   cannot be read as a version (over the store's size limit) is not written over at all: the
   restore fails, as it could not be gone back to (codex round 1 on #3800). A file that is gone is
   simply written back.
   - Version N's copy is read **before** that: recording the file can push the oldest copy out of
     the store, and the oldest is a version the list offers (found while fixing round 2).
   - Just before writing, the file is read again: if an agent or an editor changed it while it was
     being recorded, the restore fails rather than write over a change nobody kept (codex round 2).
     The window left is the one between that read and the write.
2. Version N's copy is written to the file.
3. That is recorded as a new version by the user, **always its own version**
   (`recordRestored`): `recordContent` folds consecutive user changes nobody was told of into one,
   which would have replaced the version holding the change just written over.
4. Because it is the user's change, the conversations about the document are told of it with their
   next message, as for an edit by hand.

Restoring the version the file already holds changes nothing. A version or a document this
workspace does not have is a 404; a failure to write the file is a 500.

## Wire

- `GET /api/office/documents/:id/versions` → `{ versions: OfficeVersionRow[] }`, newest first
  (`common/officeDocuments.ts`). It asks `requestOriginAllowed` as the list does, which lets every
  GET through (`same-origin-guard.ts`: a cross-site page cannot read the answer).
- `POST /api/office/documents/:id/versions/:n/restore` → `{ ok, version }`; `n` must be a positive
  safe integer (400 otherwise).
- Both are this machine's own, with the other office routes in the remote route census.
