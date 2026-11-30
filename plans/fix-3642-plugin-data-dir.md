# fix: give a plugin's data / config directory MulmoClaude's name (#3642)

## Problem

A factory plugin's private directories are `<workspace>/<area>/plugins/<name>/`, and both apps open
the same workspace (`~/mulmoclaude`). The two apps name the directory differently:

- MulmoClaude: `encodeURIComponent(pkg)` — `server/plugins/runtime.ts` `sanitisePackageNameForFs`, and
  plugins such as edgar / email print that path to the user.
- MulmoTerminal: a slug — `@mulmoclaude/google-plugin` → `_mulmoclaude_google-plugin`.

So one plugin keeps two separate states, one per app. Today that reaches `@mulmoclaude/google-plugin`,
the one loaded package that writes through `files.data` (`state.json`). Runtime plugins (#3642) would
widen it to every plugin the user installs, which is why it is fixed first and on its own.

## Change

- `server/infra/tools/pluginDirName.ts` (pure): `pluginDirName` = `encodeURIComponent(pkg)`, refusing
  `""`, `.` and `..` (which `encodeURIComponent` leaves alone and which would not be one directory
  below `plugins/`); `legacyPluginDirName` = the old slug; `planPluginDirMove` decides what to do with
  an older directory.
- `server/infra/tools/pluginRuntime.ts`: the first time a package's data or config directory is used in
  a process, a directory under the older name is renamed to the current one — only when nothing is at
  the current name. When both exist, the current one is used and the older one is left untouched with a
  warning: the current one is MulmoClaude's, and merging two states is not this app's decision.

## Not changed

- MulmoClaude, and the rule itself: this side adopts MulmoClaude's name. Moving the rule into
  `@mulmoclaude/core` so neither side can drift again is follow-up work once core is published with
  `./runtime-plugins` (receptron/mulmoclaude#3690).

## Verification

- `test/server/infra/tools/pluginDirName.spec.ts`: the name equals MulmoClaude's for real package
  names, never carries a separator, refuses `""` / `.` / `..`; the move decision over every state.
- `test/server/infra/tools/pluginRuntime.spec.ts`: data lands under the current name; an older
  directory is carried across for data and config; with both present the current one wins and the
  older is kept.
- Each rule was broken in turn and the specs went red.
