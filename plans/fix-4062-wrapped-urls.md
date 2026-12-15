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
- `terminalUrlRows.ts`: the URL rule. URLs are found and accepted as `WebLinksAddon` does (its
  pattern and its parse check, copied into `common/terminalUrl.ts` since it exports neither), so a
  joined URL's last character is one the addon's could end on. Any run may continue — a seam no URL
  crosses is cut afterwards, and the edge can fall inside the scheme. An agent's break (not xterm's
  soft wrap) joins only when the next row is indented, the leading run immediately below the break holds no
  `http(s)://`, in any letter case (`[https://…]`, `Https://…` included), and the two runs together, in columns, are wider than the indented row
  less the edge slack: a word-wrapper splits only a word wider than its box. The blank xterm leaves
  in the last column when a wide glyph wraps is not read as a space, and a break is also forced when
  the next row's first glyph is wider than the box columns left on the row above. A chain of joined rows longer
  than the rows read each way from the hovered one (eight) gives this provider's link on none of its
  rows — measured before trailing characters are trimmed, so every row agrees — and each row falls
  back to the addon's link on that row. Only URLs crossing an agent's break are returned; a URL only
  xterm wrapped stays the addon's. A joined link that holds a second scheme after its own start (one
  split across rows, which no single row shows) is never returned: the chain falls back to the addon.
- `terminalUrlLinkProvider.ts`: `registerUrlLinks` registers the provider and then loads
  `WebLinksAddon` (called from `buildTerminal`). xterm removes a later provider's link where it
  overlaps an earlier one's, so the addon's link to the first half gives way. Opens in a new tab with
  no opener, on a left click.

## Not here

- How a URL opens (unchanged: a new tab).
- Ambiguous on screen, and joined: a URL that ends within the edge slack, with nothing written after
  it (any printed whitespace, ideographic and no-break spaces included, is read as a separator and stops the join), followed by an indented word
  that together with it overflows the row, including when the URL's last visible character is
  punctuation (`…/page.` then `  Next`: the period becomes part of the URL), so a separate word can
  be absorbed. Nothing on the screen tells these from a split URL.
- A URL whose query carries an unencoded `http(s)://` is not joined at a break when that scheme
  starts in the leading run below the break, and is never returned as one link once joined.
- A break after a hyphen keeps the path rule's test (#3920), which allows the slack first and then
  compares the next piece with the PHYSICAL columns left, not the box's: a hyphenated URL broken
  further from the edge than the slack, whose next piece fits the physical remainder but not the
  box's, is not joined (the wide-glyph rule aside); it keeps the addon's first-row link, as before.
- A next row that is a lone `*` is not joined, though the addon could end a URL on one: alone at the
  start of an indented row it is far more often a list bullet than the last character of a URL.
- A joined URL that names a user (`user@host`) is never returned: a word joined after a complete host
  (`example.com` + `@example.org`) would move the destination to another host. An `@` in the path is
  unaffected. Such a URL keeps the addon's links.
