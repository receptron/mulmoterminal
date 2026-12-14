# feat: npm package link beside the cell path (#4030)

## What

When a cell's directory belongs to a package published on npm, the cell header shows the npm
logo beside the open issue / PR counts (#4008); clicking it opens the package's npmjs.com page.

## Decisions

- **Which package.json.** The first one present walking up from the cell's physical cwd (symlinks
  resolved) to the git root (the directory holding `.git`). A cell opened in a monorepo's
  sub-package shows that package; a directory outside any repository looks at its own package.json
  only. A package.json that is present but unusable (unreadable, over 1 MiB, not JSON, not a
  regular file, or a symbolic link where the platform can refuse one) stops the walk with no link rather than falling through to a parent's package.
- **When it shows.** The package.json has a valid npm `name`, no truthy `private`, and does not
  publish elsewhere (`publishConfig.registry` or `publishConfig["@scope:registry"]` off
  `registry.npmjs.org`, or `access: "restricted"`);
  the checkout names a repository (git remote, or its package.json `repository`); the registry has
  the name (`/<name>/latest`, redirects refused); and that latest version's `repository` is one of
  the checkout's. A name alone would link a scratch folder called `aaa` to a stranger's package
  (seen on a real machine), and a name never published to a 404 page. A package published without
  a `repository` field is not linked. A registry failure shows nothing.
- **What leaves the machine.** A public package name, sent to `registry.npmjs.org`, and only for a
  package that passes every local check above — so an internal package marked private, published
  elsewhere by its own manifest, or in a folder with no repository is never named to the public
  registry. A name kept private only by configuration this cannot see (an `.npmrc`), or never
  published at all, can still be asked about.
- **Comparing repositories.** An id needs at least two path segments (owner and name), so two
  fields naming only a user or group page never match. Both sides go through the git remote parser (`forgeOf`) after npm's
  shorthands (`github:o/r`, bare `o/r`) are expanded, and are compared as `host/project`,
  lower-cased, with GitHub cut to `owner/repo` so a monorepo's `.../tree/main/packages/a` matches.
- **Cache.** The server caches the registry's answer per package name: a definite answer for an
  hour, a failure briefly, so a flaky network is retried soon. Requests for one name in flight at
  once share one lookup. The page asks once per cwd change; it does not poll.
- **Bounded reads.** package.json is opened once, nonblocking and without following a link
  (both flags are absent on Windows, where a symlinked package.json is read), its type checked on
  that handle, and read up to 1 MiB + 1 byte; the registry's answer is read through `fetchBounded`
  with a time and size limit.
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
