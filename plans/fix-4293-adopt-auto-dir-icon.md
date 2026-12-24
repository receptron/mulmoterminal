# Settings shows the favicon switch as on when the config turned it off (#4293)

## Cause

`autoDirIcon.ts` exports a setter that nothing calls. The page never takes the value `/api/config` sent, so the
checkbox stays on its default. The server reads the file itself, so the icons are right and only Settings is wrong.

## Change

- `adoptServerSideSettings` sets it with the other settings the page only displays.
  That function moves to a file of its own, unchanged otherwise: `useAppConfig.ts` was at the lint limit for lines.
- A spec collects every flag made by `createGlobalFlag` that Settings imports, answers the config with each one
  flipped, and expects all of them to follow. The next flag nobody adopts fails there.

## Checked for the same gap

The other setters under `src/composables` have a caller, and so has every other `createGlobalFlag`.
