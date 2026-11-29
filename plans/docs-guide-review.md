# Reviewing the whole guide for what is hard to follow (#3613)

## Problem

The guide grew one feature at a time, often written from the pull request that shipped it. Pages
carry internal names, release-history asides, the same explanation in two places, and steps that no
longer match the app.

## Decision

- One PR per side-menu category (Essentials, Terminals and agents, Settings, Extensions, Comparisons),
  so each can be reviewed and reverted on its own. Both languages change together.
- The reader is a user. Out: source paths, function names, PR-speak, "since X.Y.Z" asides (the
  ChangeLog holds those). In: config keys, commands and files a user types, the app's own UI labels.
- Facts are checked against the code: UI labels against `src/i18n/*/{en,ja}.ts`, defaults and
  behaviour against `server/`, `src/`, `common/`.
- Kept as they are: URLs, `{#anchors}` other pages or the app link to, front matter and menu placement,
  and the dated release pages (`v*.md`), which are snapshots.
- Text that is already clear is left alone.
