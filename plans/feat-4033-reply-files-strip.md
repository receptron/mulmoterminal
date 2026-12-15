# Files from the agent's last reply, in a strip in the Files pane (#4033 step 2)

## Problem

An agent that writes a video or a page often never prints its path on the terminal, or prints it
somewhere the user has scrolled past. The reply itself names it, as a markdown link or a path in the
prose. Today the only way to open it is to find that path and click it.

## Decided with the user

- The strip refreshes on its own when the agent's turn ends (the cell leaves "working"). Agents that
  report no turn edges (grok, muse) refresh when the pane's cell changes and from a refresh button.
- Local cells only. A remote cell's pane shows no strip, as outside files are local-only (#4037).
- The SERVER extracts the paths from the reply and keeps only files that exist; the client never
  sends a path to be checked.
- Nothing opens by itself: a click on a strip entry opens it in the pane.

## Design

- `common/filePathLinks.ts`, `common/filePathLocation.ts` — the terminal's path recognizer, moved
  unchanged from `src/composables/` so the server reads a reply with the same rule the terminal
  links by.
- `common/replyFiles.ts` (pure) — candidate paths in a reply, a line at a time. marked's INLINE lexer
  (GFM off) finds each line's links and images, as the renderer reads a link (titles, escapes, nested
  brackets); its block lexer is not used, being superlinear on nested lists and quotes, so a link
  spanning lines or written as a reference is read as text. Destinations (query and fragment dropped
  before decoding, local `file:` URLs) that are not URLs, anchors or another host. The rest of the line
  is read raw, as the terminal shows it, with each link's span blanked — rendered text would turn
  `pkg/__init__.py` into emphasis. The reply is capped, a long line reaches the recognizer as
  overlapping windows (a name cut where a window begins, or in a word a window had to cut through, is
  dropped rather than offered as its tail), and a line marked cannot parse reads as no links. Only names
  of a local shape pass (`isLocalName`, after decoding): an allow-list — no network form, no `:` past the
  drive, no backslash in a POSIX name (the pane would read it as a separator and open another file).
  Also the answer's shared type.

- `server/session/transcript/reply-files.ts` — resolves candidates against the session's directory
  (`~/` against home), skips any that resolve to a network name, through a folder named `~` (the pane
  would read it as home) or, on Windows, to a device by the file API's `namesAWindowsDevice`, offers
  nothing under a POSIX directory whose name holds a backslash (the pane's path from the cell would
  name another file), keeps
  regular files that exist,
  with a cap on lookups and on the list. Disk access is injected.
- `GET /api/transcript/last-turn-files?session=&agent=` — next to `/api/transcript/last-turn`, the
  same session target and transcript id, answering `{ files: string[] }` (absolute paths).
- `useReplyFiles` — fetches for the pane cell's session and agent; on a change of either it clears at
  once and reads once, and the same source reads again when its status leaves `working`
  (`replyStatus`: working only on background tasks counts as idle, since the answer is final). Keeps only
  kinds the pane can show (`isPaneViewable`).
- `replyStripSession` (pure) — the strip's session only once the pane has moved to the selected cell,
  on this machine, at its directory; a refused re-root shows none.
- `ReplyFilesStrip.vue` — one chip per file (its name; the full path as the tip), under the Files
  pane's header; shown whenever there is a session, saying "none" when empty, so the refresh button is
  always there. A click goes through `tryOpenInPane`, the same path as a terminal click, so an
  outside page or video uses the one-file grant (#4037).
- `docs/agent-capability-matrix.md` gets a row: it works where the last turn is readable (row 12)
  and refreshes by itself where the working flag is driven (row 9).

## Not in this change

- A `?cwd=` naming a network share is stat'd by the shared session-route helper before this route
  runs (pre-existing for every session route); a symlink to a share is followed, as by every read.

- The Canvas / Tools / other panes show no strip: it lives in the Files pane, where a click opens.
- Remote cells. Step 3 of #4033 (links in the conversation pane).
