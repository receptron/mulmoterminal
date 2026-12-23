# Settings says when a list is full or an entry too long (#4273)

The server cuts the four lists edited through `useSavedListMirror` by count, and launchers and quick
commands by length too. The form knew neither limit, so an entry past the count appeared and vanished,
and a long command was saved cut short.

- The limits move to `common/settingsListLimits.ts`, read by the server's sanitizers and by
  `settingsValidators.ts`, so the form refuses exactly what the server would not keep.
- `<list>Limit()` says which limit is in the way; `canAdd<Entry>()` includes it, so the button, the
  Enter key and the note agree. `ListLimitNote` shows it under the fields.
- A full list says so before anything is typed: the button is off whatever is typed.
- Lengths are measured trimmed and in UTF-16 units, as the server cuts them.
- One spec drives each form at its limits; another runs what the form accepts through the server's
  sanitizers, at and around every limit.

Not done: a `config.json` written by hand past a limit. It is cut when read, and the rest leaves the
file at the next save. The pull-request repository list has no limit.
