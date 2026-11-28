# The feature list without release versions (#3605)

## Problem

`docs/guide/{en,ja}/feature-list.md` grew one line per change, each ending in the release it arrived in,
with more versions inline for later extensions. A feature was spread over several lines, each section
was a flat list in release order, and the page was hard to read.

## Decision

- No release versions on the page. "When did this arrive" is answered by `docs/ChangeLog.md` and the
  dated setup guides; the list answers "what can it do".
- Each section gets short sub-headings; a feature and its extensions are one line, written plainly.
  Fixes and internal changes stay out, as before.
- `as_of` stays, pinned by the spec, so a release still has to touch the page. The spec now refuses any
  `vX.Y.Z` on the page instead of only ones later than the package, so the old format cannot creep back
  through a release commit written from habit.
- `CLAUDE.md` (Publishing a release, item 4) says to fold a release's additions into the line they
  extend. The `mulmoterminal-help` skill answers "since version X" from the ChangeLog.

## Left out

`plans/docs-feature-list.md` records the original design of the list and is left as history.
