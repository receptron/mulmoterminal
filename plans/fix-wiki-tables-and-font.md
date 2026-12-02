# fix: wiki tables get borders and padding, and the wiki screen uses the sans font (#3665)

## What happened

- `src/style.css` shares the rendered-markdown rules between wiki pages (`.wiki-body`) and replies
  (`.md-prose`), but its table rules were written for `.md-prose` only. A wiki table had no borders,
  no cell padding and no header background.
- `tailwind.css` ships without preflight and nothing sets a font on `html`/`body`. The other
  overlays name `font-sans` themselves; `WikiBrowseOverlay.vue` did not, so the wiki fell back to the
  browser's default serif.

## Change

1. The `table` / `th` / `td` rules are shared with `.wiki-body`, with the theme variables they
   already use, so a theme switch keeps them readable.
2. `font-sans` on the wiki overlay's root.
3. The issue's option A for the first column: the page keeps its 820px reading width, and wiki
   table cells get a `min-width` floor. Japanese can break between any two characters, so auto
   layout otherwise squeezes a short label column beside a long one until "タイトル" wraps.
   The floor applies wherever `.wiki-body` is: wiki pages, the lint report, and Library memories (which carry both classes and whose 65ch column needs it more). Replies keep their current table sizing.

## Left out

Lists and paragraph spacing (`ul` / `ol` / `p`) are also `.md-prose`-only. That is a separate
symptom from the issue's acceptance criteria and is not changed here.

## Tests

`test/scripts/style-wiki-tables.spec.ts` reads the stylesheet: every `.md-prose` table rule also
names the matching `.wiki-body` selector, the wiki cell floor exists, and the overlay's root names
`font-sans`. Layout itself was checked in a real browser, since jsdom does none.
