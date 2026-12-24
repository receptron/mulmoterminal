# verify-scratch start gives up on a running launcher (#4234)

## Cause

`start` waits until `ps` shows the launcher's script path. The launcher renames itself to `mulmoterminal :<port>`
early on, and `ps` shows only that name afterwards. On a loaded machine the first look can come after the rename, so
the path is never seen, and the server that is running is stopped.

## Change

`firstLauncherRecord` in `verify-scratch-plan.ts` watches the child just spawned and decides what to record. Seen
under its script path, it is recorded as before. Seen under the title, it is recorded with the command line it was
spawned with. Once the child has exited it is not looked at any more: the pid can be another launcher's by then.

## Not done as the issue suggests

The issue proposes accepting the title in `launcherMatches` too. A record holding only the title does not say which
checkout it came from, and `doctor` would then call another checkout's launcher this one's. Recording the spawned
command keeps that check as it is.
