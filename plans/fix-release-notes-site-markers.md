# Release notes show Jekyll markers as text (#3817)

## Why
The What's new dialog and Settings > Release notes render `docs/guide/{en,ja}/v*.md` through
`server/whatsNew/guidePage.ts`, which kept what only the Jekyll site understands: kramdown attribute
lines (`{: .no_toc }`, `{: .note }`, `{: #anchor }`, `{:toc}`), the `- TOC` item, and
`{{ site.baseurl }}` inside link targets, which the link resolver then turned into a broken URL.
#3811 dropped the first group for the feature list only.

## What
- `server/whatsNew/siteSyntax.ts` (pure): drops the marker lines and fills `{{ site.baseurl }}` with
  the site's base path, which is empty: it is served at its domain root (`docs/CNAME`).
- Marker lines inside a fenced code block are kept; `{{ site.baseurl }}` is replaced there too, because
  Jekyll runs Liquid before Markdown and the published page does the same.
- `toGuidePage` applies it to the body before the heading and link handling, so every guide page the
  app renders gets it; the feature list's own copy of the stripping is removed.
- `test/docs/guide-pages-in-app.spec.ts` (renamed from `feature-list-page.spec.ts`) converts the
  feature list and every release guide and fails on leftover Jekyll/Liquid syntax or a relative link.

## Behaviour
Release notes change only where a page had site syntax. The feature list's output is unchanged.
