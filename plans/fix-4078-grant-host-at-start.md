# fix: a read answers to the host it was sent to (#4078 item 3)

## Problem

`readMedia` and `readText` in `src/composables/useOpenFile.ts` read `ctx.host()` again after the
response arrived. When the pane moved from a remote cell to a local one while the read was out, the
remote's answer was judged as a local one: a remote path behind a symlink (#3301), or a remote
outside page (#4033), was sent to THIS server's `/api/files/grant`, and minted a one-file URL there
for a file nobody asked for. The grant is requested before adoption, so the generation check that
guards adoption cannot prevent it.

## Change

`load` takes the host once, before the read, and hands it to both readers. Every decision a reader
makes after its wait (the symlink refusal on a remote host, `outsideGrantPath`, the page-preview
URL of a 413) uses that host.

## Not here

Items 1, 2 and 4 of #4078.

## Verified

`test/src/composables/readHostAtStart.spec.ts`: four host-switch cases, one per decision a reader makes
after its wait (a remote symlinked video, a remote outside page, remote outside media, a remote page
too large to edit). Each turns red when its own decision reads the live host again; a local
symlinked file is still granted.
