# feat: say on the enlarged cell's header that its last reply named files (#4065)

## Problem

The Files pane's strip of the last reply's files (#4044) opens a file an agent's reply named in the
right pane, including a video outside the cell (#4037). But it sits inside the Files pane, which has
no button of its own on the cell header, so someone who never opened the pane never sees it. In
#4033 the reporter pressed the link inside Codex's own reply instead, which Codex hands to its own
preview: with its `tui_workspace` feature on (the default) Codex shows only the link's label and
sends no path to the terminal, so MulmoTerminal cannot route that click (#4065 has the measurement).

## Change

- `src/components/replyFilesMark.ts` (pure): the count (the latest reply's files, unless that set was
  seen) and `seenFromStrip`, which decides when a set counts as seen: the strip reported rendering it
  for a session while the Files pane is on screen and the strip is about that session. Tiled or
  enlarged alike; a strip left on another session by a refused re-root reports nothing that counts.
- `ReplyFilesStrip.vue`: reports `shown(session, files)` after each render, and nothing on unmount.
- `TerminalGrid.vue`: reads the ENLARGED cell's last-reply files with the same `useReplyFiles` the
  strip uses (not for launcher or command cells, which have no agent reply), keeps the seen set per
  session, and hands the count to that cell only.
- `useReplyFiles`: one answer per source shared by every reader, the read issued last winning, so the
  strip's refresh button and the header never disagree about which files the last reply named.
- `TerminalCell.vue`: a small button in the header actions (an icon and the count) while the count
  is above zero; pressing it opens the Files pane as the path menu's Files item does.

## Not here

- Retrying a re-root that a failed save refused. Every Files entrance leaves the pane where it is
  then, today; the mark stays up because the strip is not showing that cell, which is the honest
  signal. A retry was tried in review and moved the pane's owner before its snapshot was taken.

- Tiles and thumbnails get no mark: the Files pane is the enlarged cell's.
- Launcher (Shell) cells get no mark: they are `LauncherCell`, not `TerminalCell`, and have no
  agent reply. The cells #4033 is about (Claude, Codex) are `TerminalCell`.
- Files of older replies (the strip reads the last one only).
- Opening the link inside Codex's own reply in the right pane: impossible while Codex keeps the
  path to itself; the guide documents `--disable tui_workspace` and its costs (separate PR).

## Verified

On a scratch server (`verify-mulmoterminal`) with `CLAUDE_BIN` pointing at a stand-in script, so a
Claude cell starts without a real agent, and a planted transcript for its session:
enlarging shows the mark with the count; pressing it opens the Files pane with the strip listing the
files and the mark gone; closing the pane keeps it gone; a later reply naming another file brings it
back; a reply naming none shows none.
