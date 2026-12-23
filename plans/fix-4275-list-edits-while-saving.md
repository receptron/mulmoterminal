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
- "Reload config file" reloads the page, which would drop a save still waiting its turn. It waits for them.

What changes besides: a refused edit goes back off the list, with the reason shown, as #4253 did for
checkboxes. Before, it stayed as if saved until Settings was reopened. What was typed for it has to be
typed again.

Not done: reloading or closing the page with the browser's own controls while a save waits its turn; two browser tabs editing one list. Each still sends its own whole copy.
