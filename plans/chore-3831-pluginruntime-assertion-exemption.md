# chore: drop the type-assertion exemption for pluginRuntime.ts (#3831)

## Why

The `consistent-type-assertions` allowlist in `eslint.config.js` exempted
`src/composables/pluginRuntime.ts` because gui-chat-protocol 1.x let the plugin choose `T` in
`dispatch<T>(args)` / `subscribe<T>(name, handler)`, so the host could only assert. From 2.x the
plugin passes a reader, and `pluginRuntime.ts` implements both with no assertion. The entry
protects nothing and would hide a new `as` in that file.

## Change

- remove the entry and its comment from the allowlist

## Verification

- `npx eslint src/composables/pluginRuntime.ts` is clean with the rule on
- `yarn lint`, `yarn typecheck`
