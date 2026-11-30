# chore: move the test-only FAQ parser out of the package (#3688)

## Goal

`server/skills/faqEntries.ts` is used only by specs, yet it shipped twice: as source through
`files: ["server/skills/"]`, and compiled as `build/server/skills/faqEntries.js` because the server build
compiles `server/**/*.ts`.

## Change

- Move it to `test/helpers/faqEntries.ts` and point the three specs that import it there.
- Nothing at runtime imports it, so the server and the package lose nothing.

## Verification

- The specs that import it pass from the new location; `yarn typecheck` passes.
- After `node scripts/build-server.mjs`, `build/server/skills/` is not emitted, and the packed tarball
  lists no `faqEntries` file (`tar tzf <tarball> | grep faqEntries` prints nothing).
