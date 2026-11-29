# chore: lift the ws pin (#3634)

`ws` was held at exactly 8.23.0 (`dependencies.ws` and `resolutions.ws`) on the belief that 8.23.1
made `headlessPreview.spec.ts` time out on Windows. The time-outs were the harness's `server.close()`
waiting on Chrome's preconnected socket under Node 24, fixed in #3645 (`plans/fix-3634-harness-close.md`);
they continued while the pin was in place, so the pin was never the cause.

- `dependencies.ws` back to a caret range (`yarn add ws@^8.23.1`).
- `resolutions.ws` removed, so `puppeteer-core` and the others resolve `ws` on their own again.
- Lockfile deduplicated for `ws` only: one 8.23.1 entry, and engine.io-client keeps its own
  `~8.21.0` copy as it did before the pin.

Verified by a clean `--frozen-lockfile` install (resolves 8.23.1) and the specs that import `ws`,
plus Windows (PR) on this change.
