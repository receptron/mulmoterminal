# Settings before the first config read (#4278)

## Problem

Settings opens before the page has read `config.json`: the first `GET /api/config` failed and is being
retried, or its answer could not be read. Everything there is then its default, the lists empty, and a
list is saved whole. Adding one entry replaced the file's list with that entry.

## Decision

A section that saves to `config.json` is not created until the config was adopted. In its place is a
line saying why, with **Read again**.

- **Not created, rather than disabled.** A disabled control would show the default as if it were the
  setting, and a section that keeps a draft would have started it from the default.
- **All of them, not the lists only.** Toolbar pins, roster line counts, header colours and bot jobs are
  sent whole too, and a lone checkbox shows a default that may not be the setting.
- `SAVES_TO_CONFIG` in `settingsTabs.ts` is a record over every tab, so a new one has to answer.
- `configAdopted` is set after every value was adopted, in the config reader, and never goes back.
- **Read again** keeps the focus while it reads and says when it failed. When the section opens, the focus
  moves to it if it was on that button.
- The clone remembered for a repository's issues is written outside Settings, merged into the map this
  page has. It is not written before the read.

## Left as it is

- What else a waiting section holds waits with it: the theme, the blinking of waiting rows, bot tokens,
  surviving sessions, the skill buttons.
- `wholeListSaver` still handles an edit made before the first read, which Settings no longer makes.
