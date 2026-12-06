# feat: the ctx chip shows the tokens left, switched by a click (#3878)

## Request

The cell header's `ctx` chip (Claude Code, Codex, Antigravity and the rest) shows how full the
context is as a percentage. Let the user choose to see the tokens LEFT instead — `ctx 199k left` —
and switch between the two with a click.

## Decisions

- **Remaining = window − used**, from the same reading the percentage comes from
  (`readContext` in `src/components/modelBadge.ts`). When the window or the usage is unknown the chip
  shows no count in either mode, and an overflow (usage past the recorded window) stays `ctx ?` —
  a negative "left" would be the same wrong number the percentage refuses to show (#985).
- **The count is formatted by `formatTokens`** (`src/components/cellDisplay.ts`), the formatter the
  usage chip already uses, so the two chips agree on `199k` / `1.2M`.
- **One choice for every cell, remembered per browser** (`localStorage`), like the board's
  open-work toggle. Clicking any cell's chip switches them all. The user picked this over per-cell.
- **The chip becomes a `<button>`**, which also keeps a click on it from zooming the cell —
  `shouldZoomOnHeaderClick` already ignores clicks inside a button.
- **The tip carries both readings** (used / window, percent, left) whichever mode the chip shows,
  plus one line saying what a click does.

## Tests

- `modelBadge.spec.ts`: remaining text for measured / overflow / no-window, both modes; the tip
  carries the remaining count.
- `contextChipDisplay` load/parse: unset, corrupt, and stored values.
- `ModelContextBadge.spec.ts`: a click flips the text and persists the choice.
