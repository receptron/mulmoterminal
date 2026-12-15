# #4062 — a URL an agent broke at its box edge links whole

## Problem

Codex and Claude Code break a long word at the right edge of their box and indent the next row; the
terminal never marks that row as wrapped (`capture-pane -J` does not join it). #3920 taught the
file-path links to read such rows as one line. URLs are linked by xterm's `WebLinksAddon`, which joins
only xterm's own soft wrap, so a URL broken this way linked only its first half.

## Change

- `terminalWrappedRows.ts` reads rows through a `RowLinkRule` (what a link is, the run of link
  characters at a row's end and start, which tails may continue, an optional extra seam check).
  `computeRowLinks` / `continuationColumn` keep their signatures and pass the path rule.
  Behaviour-preserving: proved by running the old file beside the new over generated grids, including
  long paths (POSIX and Windows) chopped across rows; zero differences, and each mutation of an edited
  line produced differences.
- `terminalUrlRows.ts`: the URL rule. URLs are found with `WebLinksAddon`'s own pattern
  (`common/terminalUrl.ts`), so a joined URL ends where the addon's would (no closing bracket, quote or
  sentence punctuation). Any run may continue — a seam no URL crosses is cut afterwards, and the edge
  can fall inside the scheme. A seam joins only when the two runs together are wider than the next row
  could hold: a word-wrapper splits only a word wider than its box, so a short URL ending at the edge
  followed by a word stays a URL and a word. Only URLs crossing an agent's break are returned.
- `terminalUrlLinkProvider.ts`, registered before `WebLinksAddon` in `useTerminalConnections.ts`:
  xterm removes a later provider's link where it overlaps an earlier one's, so the addon's link to the
  first half gives way. Opens in a new tab on a left click.

## Not here

- How a URL opens (unchanged: a new tab).
- A complete URL that fills its row exactly, followed by a word on the next row, reads the same as a
  URL broken there; it is joined. The screen holds nothing that tells the two apart.
