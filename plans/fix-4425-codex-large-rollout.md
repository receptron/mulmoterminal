# fix #4425: a codex cell with a rollout over 512 MB stays idle after a server restart

Issue: https://github.com/receptron/mulmoterminal/issues/4425

## Cause

On a reattach `skipTo` read the rollout from byte 0 to its end as one string. Past V8's string limit
that throws, the exception ended the watch loop, and `trackCodexActivity` dropped it without a word.
Below the limit it worked, at the price of holding the whole file in memory.

## Fix

- `server/session/activity/codex-rollout-scan.ts` reads a range in chunks. All reads of one scan go through one open file.
  - `lastBoundaryBefore` walks back from the offset until it meets a boundary. There is no window:
    a turn can be longer than any fixed one, and its start would be missed. The file's end is checked
    again afterwards, since reading backwards does not notice that it was cut off.
  - `boundariesIn` reads a poll's range forwards. The same throw was possible there, when a file restarts
    or a single poll finds a very large addition.
- The watcher keeps its rules: the torn last record is carried into the tail, an end behind a torn record
  is held, and a range the file no longer holds is asked for again. A poll still reports all of its range or none.
- A watch that ends on an exception is logged with its session and file. A rollout that is gone stays silent.

## Not changed

- A cold `codex resume` does not read what is there.
- A single record close to the string limit (within one chunk) or over it still ends the watch, now with a log line.
- `fs.stat` failures other than a missing file stay silent, as before.

## Verification

- Old and new compared over generated rollouts, cut at random places and chunk sizes.
- The watcher run against a file over 512 MB.
