# Specs leave the developer's own home folder alone (#4342)

## Problem

The server settles where its state lives from the home folder when a module is loaded. A spec that loads one of these modules
without moving the home folder first reads and writes the developer's own `~/.mulmoterminal`. One spec failed from its second
run on, on the directory the first had saved there. CI does not see it: every runner starts with an empty home.

## Change

- `test/support/setup-scratch-home.ts`, the first of the `setupFiles`, gives every spec file an empty home folder before any
  module of the server is loaded. A spec that moves the home folder itself goes on as before, and puts back this one.
  It also drops the variables that put an agent's folder, or ours, outside the home: a run started from a cell inherits them.
- `test/support/spec-homes.ts` (`globalSetup`) makes the folder they are in, and removes it after the whole run. Removing each
  with its file left some behind: a write still on its way made the folder again.
  A server keeps dropped files in the temp directory, in a folder named after its home. Each home gets that folder with it, made
  new and recorded, and only what is recorded is removed. Where the account's home is not known, no spec starts: every home
  would share the live server's names.
- The home folder also decides the name of the tmux server, so a spec that reaches tmux no longer names the developer's live one.
  The spec that pinned the live name goes by the home folder it runs under; `home-scope-wiring.spec.ts` still pins the live one.

## Not changed

- What earlier runs left in a developer's home folder.
- Folders for dropped files that a spec leaves in the temp directory under a home it made itself.
- Specs that move the home folder themselves could drop that now. Left as they are.

## Checks

The whole suite, and the state files in the real home folder before and after it.
