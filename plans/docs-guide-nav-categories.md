# Categories in the guide's side menu (#3607)

## Problem

Each language's side menu listed every page flat: the guide pages, then over 150 dated release pages.

## Decision

- just-the-docs 0.10 nests three levels, so each language gets six category pages
  (`docs/guide/{en,ja}/{essentials,terminals,settings,extensions,comparisons,changelog}.md`,
  `has_children: true`). Every other page names its category as `parent` and the language as
  `grand_parent`. The two `ChangeLog` categories share a title and are told apart by `grand_parent`,
  as the theme does.
- Categories (en / ja): Essentials / 基本機能, Terminals and agents / ターミナル周り, Settings / 設定,
  Extensions / 拡張機能, Comparisons / 比較, ChangeLog. Pages are numbered 1..n inside their category in
  reading order; release pages keep their descending `nav_order`.
- URLs do not change: a page's URL comes from its path, not its parent.
- `test/docs/guide-nav.spec.ts` fails a page that is not under a category of its language, and a release
  page not under ChangeLog. `CLAUDE.md` (Publishing a release) says where the new page goes, and its
  command for the next `nav_order` now sorts the number rather than the whole line.

## Checked

`bundle exec jekyll build` in `docs/`, and the built sidebar read back from the HTML for both languages.
