# Specs leave the developer's own home folder alone (#4342)

## Problem

The server settles where its state lives from the home folder when a module is loaded. A spec that loads one of these modules
without moving the home folder first reads and writes the developer's own `~/.mulmoterminal`. One spec failed from its second
run on, on the directory the first had saved there. CI does not see it: every runner starts with an empty home.

## Change

- `test/support/spec-homes.ts` (`globalSetup`) makes one folder for the run, and removes it at the end. It is all that is removed.
  Removing each home with its file left some behind: a write still on its way made the folder again.
- `test/support/setup-scratch-home.ts`, the first of the `setupFiles`, gives every spec file an empty home folder in it before any
  module of the server is loaded (`useSpecHome` in `spec-home.ts`). A spec that moves the home folder itself goes on as before,
  and puts back this one.
- The temp folder is moved into the run's folder too. A server keeps dropped files there, under a name made from its home, and
  they were left in the real one for every home of every run.
- The variables that name a folder to use instead of one in the home are dropped: a run started from a cell inherits them.
- An account whose home is not known runs no spec: every home would get the live tmux server's name.
- The home folder also decides the name of the tmux server, so a spec that reaches tmux no longer names the developer's live one.
  The spec that pinned the live name goes by the home folder it runs under; `home-scope-wiring.spec.ts` still pins the live one.

## Not changed

- What earlier runs left in a developer's home folder.
- Specs that move the home folder themselves could drop that now. Left as they are.

## Checks

The whole suite, and the state files in the real home folder before and after it.
