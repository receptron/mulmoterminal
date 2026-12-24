# A conversation closed in the office gives way to another conversation (#4219)

## Problem

Closing the enlarged cell enlarges the one beside it (`closeCell`). In the office that is whatever terminal is next in
the grid, a shell or another project's, even when another conversation is there. The office chose its conversation once,
on entry.

## Change

`useOfficeCell` answers a function that closes a cell. Outside the office, or for a cell that is not the enlarged one, it
is `closeCell` as before. For the office's enlarged cell it then chooses by the rule of `enterOffice`, the same as on
entry. `dropCell` in `GridView.vue` calls it, which the close button, an agent that ended and the server's close notice
all go through.

## Decisions

- **No conversation left, chat on screen: a new one starts.** With nothing enlarged the office would draw the grid of
  terminals, which is what the issue is about.
- **No conversation left, another place on screen: none starts.** A session nobody asked for is not started behind the
  documents. It starts when the chat is shown, as on entry.
- **One spelling of the workspace.** A conversation is one whose directory is the workspace, compared as text. The server
  answered `CLAUDE_CWD` as written, and a session's directory without the separator at its end, so none was found and
  another was started. It is read in the same spelling now (`server/config/workspace-dir.ts`).
- **The keyboard.** The conversation brought up takes it only from the closed cell, or when nothing had it.
  It can take it late, once its session has answered or its animation is over, so it is asked again right then.
- **Closed again behind the documents**, while another conversation is being opened there: chosen again too.
- **What is saved.** A conversation the office starts by itself, however the last one closed, is answered for some time
  later. That answer is saved as one cell, not as this tab's copy of the grid, which another tab may have changed since.
  A launch that reports the agent its cell already has is no longer a change (`setCellAgent`).
- The three grid views are not touched.
