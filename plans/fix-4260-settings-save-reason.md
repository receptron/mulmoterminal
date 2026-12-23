# Settings says why a setting was not saved (#4260)

The server answers a refused `POST /api/config` with a sentence, and `postConfigField` dropped it.

- Server: the refusals carry a word (`code`, `common/configSaveRefusal.ts`) next to the English
  sentence, so the browser can explain them in the UI language. `unreadable` also names the copy kept.
- `postConfigField` turns every failure into a reason and keeps the last one in
  `src/composables/configSaveFailure.ts`. Every Settings control that saves one config field goes
  through it, so none of them needs code of its own.
- `ConfigSaveFailureNotice` shows it above the modal's footer, whichever section is open.
- It goes when a later save is taken or Settings closes. A save asked for before the failure does not
  clear it: two toolbar pins ticked in a row are sent one after the other, and the second would
  otherwise hide why the first went back.
- A failure that arrives after Settings was closed is shown the next time it opens.
- When no answer came, the text says it is not known whether the setting was saved.
- The clone remembered when starting an issue is saved outside Settings, so it is not explained there.
- Bot jobs had a message of its own for this, without the reason. Removed.

Not done: editors that save through their own routes and already show a message (custom agents,
accounts, providers, header buttons and chips, theme colours, shortcuts, per-directory settings).
