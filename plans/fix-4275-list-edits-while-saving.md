# A settings list keeps edits made while an earlier one is being saved (#4275)

Five lists send themselves whole on every edit. `useSavedListMirror` followed the stored value, which
moves with each answer, so an answer to the first edit took the second off the screen until its own
answer came. An edit in between was built, and saved, without it.

- Their savers in `useAppConfig` become `createWholeListSaver`, as the notification sounds already are:
  one request at a time, so the server ends on the last edit, and `edited` is the last value sent while
  any save is under way.
- The sections are given `edited`. Everything else keeps reading the stored value.
- `useSavedListMirror` no longer tracks a draft: the saver has its own. `publishDraft` had no other user
  and is removed.

- A config read that started before a save was taken no longer puts the older list back (`startRead`), for
  every list saved this way. A refused edit goes back to that value, so it has to be the right one.
- An edit whose answer never came may be on the disk, so it stays on the list until a later save or a
  config read settles it. Put back, the next edit would be sent without it and take it off the disk.
- The first config read is a boundary: an edit made before it was built on a list that never came from
  the server, so nothing after the read is built on it.
- "Reload config file" reloads the page, and Quit stops the server, which would drop a save still waiting
  its turn. Both wait for them first, and go no further when one of them failed, since the reason is
  shown on this page only. Once the server has read the file, a failure no longer stops the page from
  being reloaded: it is out of date by then.
- A failure is remembered per list, so that one list's does not hide another's.

What changes besides: a refused edit goes back off the list, with the reason shown, as #4253 did for
checkboxes. Before, it stayed as if saved until Settings was reopened. What was typed for it has to be
typed again.

Not done:

- Editing before the first config read has arrived (#4278).
- Reloading or closing the page with the browser's own controls while a save waits its turn.
- Two browser tabs editing one list. Each still sends its own whole copy.
