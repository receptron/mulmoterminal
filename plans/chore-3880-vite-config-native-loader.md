# chore: vite.config.ts loads under Vite's native config loader (#3880)

## Problem

`yarn dev` warns that `vite.config.ts` uses features `configLoader: 'native'` does not support: a
relative import without a file extension. Native is planned to become Vite's default, and it loads
the config with plain Node, which resolves a relative specifier only to a file that exists.

## Decisions

- **`.ts`, not `.js`.** `.js` silences the warning but still fails to load natively: no
  `port-from-argv.js` or `client-port.js` exists on disk. Both relative imports get `.ts`.
- **`allowImportingTsExtensions` in `tsconfig.test-server.json`.** `test/config` specs import
  `vite.config.ts`, so that project type-checks it too. It is `noEmit` (inherited from
  `tsconfig.server.json`), and `tsconfig.node.json` already allows the same.

## Verification

Load the config with `loadConfigFromFile` from `vite` under the `bundle` and `native` loaders and
compare the resulting `server`, `define`, `build`, `optimizeDeps` and plugin names: both load and
agree, with and without `PORT` / `CLIENT_PORT` set, and no warning is printed. Before the change,
`native` fails with `Cannot find module`.
