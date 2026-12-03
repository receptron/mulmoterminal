# Feature list in Settings > Help (#3809)

## Why
MulmoTerminal has more features than anyone finds by looking around. `docs/guide/{en,ja}/feature-list.md`
already lists them per area and is kept current at every release (`test/docs/feature-list.spec.ts`),
but nothing in the app leads to it.

## What
- A **Feature list** tab in Settings' Help group, after Help and before Release notes. It renders the
  bundled `feature-list.md` in the UI language (ja for Japanese, en for every other locale, which is
  told the page is English), with the version it is current as of and a link to the published page.
- `GET /api/feature-list?lang=` reads the page from the package's `docs/guide/` (already in `files`),
  falling back to English. Read-only.
- The conversion reuses the release guides' (`server/whatsNew/guidePage.ts`): front matter off, the
  repeated H1 off, relative links resolved against the published page. On top of that it drops the
  Jekyll-only lines (`{: .no_toc }`, `- TOC` / `{:toc}`), which would otherwise show as text.

## Release checklist
CLAUDE.md, Publishing a release, item 4: the list is what users read in Help, so a release checks it
there. `test/docs/guide-pages-in-app.spec.ts` converts the real pages and fails when a Jekyll marker
or a relative link would reach the app.

## Left out
- The release notes leak the same `{: .no_toc }` markers. Not changed here.
- The list's content is not rewritten.
