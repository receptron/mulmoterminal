# feat: npm package link beside the cell path (#4030)

## What

When a cell's directory belongs to a package published on npm, the cell header shows the npm
logo beside the open issue / PR counts (#4008); clicking it opens the package's npmjs.com page.

## Decisions

- **Which package.json.** The first one found walking up from the cell's cwd to the git root (the
  directory holding `.git`, file or folder). A cell opened in a monorepo's sub-package shows that
  package; a directory outside any repository looks at its own package.json only, so nothing is
  read above a repository.
- **When it shows.** The package.json has a valid npm `name` and is not `private: true`; the
  registry has that name (`/<name>/latest`); and the `repository` of that latest version names the
  same repository as this checkout — its git remote, or the `repository` its own package.json
  names (which a fork still carries). A name alone would link a scratch folder called `aaa` to a
  stranger's package (seen on a real machine), and a name never published to a 404 page. A package
  published without a `repository` field is not linked. A registry failure shows nothing.
- **Comparing repositories.** Both sides go through the git remote parser (`forgeOf`) after npm's
  shorthands (`github:o/r`, bare `o/r`) are expanded, and are compared as `host/project`,
  lower-cased, with GitHub cut to `owner/repo` so a monorepo's `.../tree/main/packages/a` matches.
- **Cache.** The server caches the registry's answer per package name: a definite answer for an
  hour, a failure briefly, so a flaky network is retried soon. Requests for one name in flight at
  once share one lookup. The page asks once per cwd change; it does not poll.
- **Bounded reads.** package.json is stat'ed first and skipped past 1 MiB; the registry's answer is
  read through `fetchBounded` with a time and size limit.
- **Icon.** The npm logo (Simple Icons, CC0) as an SVG in `currentColor`, used only for an npm
  destination — the same exception GitHub's Octicons have for GitHub destinations.
- **Remote cells.** Not offered, like the counts: a remote cell's path is a plain Files button.
  The route joins `/api/forge-counts` in the never-forwarded census.

## Shape

- `common/npmPackage.ts` — the wire type and its guard.
- `server/npm/npm-package-name.ts` — pure: publishable name of a parsed package.json, the
  directories to look in, the registry and page URLs.
- `server/npm/npm-repository.ts` — pure: a `repository` field or a git remote as one comparable id.
- `server/npm/npm-package.ts` — finding the package.json, the cached registry check, and
  `POST /api/npm-package { path } -> { npm: { name, url } | null }`.
- `src/composables/useNpmPackage.ts`, `src/components/NpmIcon.vue`, the chip in `CellPathMenu.vue`.
