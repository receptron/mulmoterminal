# fix: a file path broken onto the next row links whole (#3920)

## Problem

`createFilePathLinkProvider` reads the one row xterm asks about, so a path that does not fit on a
row is never seen whole: neither half is a link (the first has no extension, the second no `/`),
or one half links to the wrong file.

## What breaks a row

Measured in a narrow tmux running Claude Code (2.1.339, 60 columns):

- Claude Code ends a row at its box edge and indents the next row. It breaks inside a long word,
  after a `-` (`a-long-file-` / `name-that-…`) and before a `/`. Nothing marks the next row as a
  continuation: xterm sees two lines.
- A terminal soft wrap is different: xterm sets `isWrapped` on the continuation row, so it needs no
  guessing.

## Rule (`src/composables/terminalWrappedRows.ts`, pure)

Row B continues row A when B is soft-wrapped, or when all of these hold:

1. A's text ends in a run of path characters (the tail) holding a separator — or the tail is A's whole
   text and A itself continues the row above it (the middle of a path over three rows) — and the tail
   is not already a path on its own (`src/foo.ts` at the end of a row stays itself).
2. B's first non-blank character starts a run of path characters (the head).
3. The break was forced: A's last character sits within `RIGHT_EDGE_SLACK_COLUMNS` of the right edge,
   or the tail ends with `-` and the head's first piece (up to its own first `-`) would not have
   fitted in what was left of A.

Then the rows are read as one line (A up to its last character, B from its first), and a seam is
kept only when a detected path link crosses it. Rows whose seam no link crosses are read alone, as
before. A chain is capped at `MAX_JOINED_ROWS` rows each way.

A link that crosses rows is handed to xterm with its start and end on different rows.

## Left out

- A break at a space inside a path (Claude Code would not break a path there unless it held a space).
- A run with a separator but no extension at a row's right edge, followed on the next row by text
  starting a path, reads as one path: `src/lib` / `utils.ts`, or `GET /api/v1/resource` /
  `docs/note.md`. A true break inside a path has the same shape (`output/mock/exam` / `ple/a.mp4`,
  whose second half is itself a path), so the two cannot be told apart from the rows; accepted.
- A path split inside its extension (`a.mp` / `4`) still links the first half, as before: the tail
  already reads as a path, and joining it would also join `src/foo.ts` / `and`.
