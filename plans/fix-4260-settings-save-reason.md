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
  otherwise hide why the first went back. A later save of the same draft (one
  editable copy of a whole list) does settle it, because it holds the refused edit too, in whichever
  order the two answers arrive. A copy started over, by reopening Settings or by a saved value coming
  down, is a new draft: it may lack the edit. Nor
  does a draft's save settle anything, whenever it was asked for, unless the server kept it as sent:
  past a list's cap it drops entries.
- A failure that arrives after Settings was closed is shown the next time it opens.
- Only the server's own refusal is called "not saved". A lost connection, a timeout and an answer that
  is not the server's (a proxy, or a 200 without the field) may follow a save that landed, so their texts say it is not confirmed.
- Without a copy of an unreadable file, neither text nor server sentence suggests removing it.
- The clone remembered when starting an issue is saved outside Settings, so it is not explained there.
- Bot jobs had a message of its own for this, without the reason. Removed.

Not done: editors that save through their own routes and already show a message (custom agents,
accounts, providers, header buttons and chips, theme colours, shortcuts, per-directory settings).
