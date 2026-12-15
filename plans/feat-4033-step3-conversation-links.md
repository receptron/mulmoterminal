# #4033 step 3 — a file link in the conversation pane opens in the right pane

## Problem

`renderMarkdownProse` (`src/markdownProse.ts`) sends every link to a new tab. A reply's link to a
file — `[clip.mp4](out/clip.mp4)`, `[a.ts:12](/repo/src/a.ts:12)`, `file:///…` — therefore opens a
second MulmoTerminal in a new tab at a path the router does not know, and the file is not shown.

## Change

- `src/composables/conversationFileLink.ts` (pure): an href to `{ path, location }`, or null for a
  URL, an anchor or another host. The destination rule is `destinationPath` from the reply strip
  (`common/replyFiles.ts`), so the strip and the pane agree on what a link names. A trailing
  `:line[:col]` is the place to open at (`locationAfterPath`).
- The conversation pane (`TranscriptPane.vue`) catches a click on a link in a reply: a file link is
  opened exactly as the same path clicked in the cell's terminal — the right pane first
  (`tryOpenInPane`, with the cell's session and host, a Cmd/Ctrl-click asking for a new pane tab),
  then the click's own route for that kind. Relative paths resolve against the cell's cwd there, as
  a printed path does. Anything else keeps its new-tab behaviour.
- One opener for both: the Outputs menu's `openOutputFile` (#4054) becomes `openFileAsClicked`
  (`src/composables/openFileAsClicked.ts`), taking the session, a location, the new-tab flag and the
  host. On a remote cell it does what that cell's terminal does: only a path under its directory is
  opened, through the remote pane, and the local fallback routes are not used.
- The pane listens on the rendered reply, not inside `MarkdownProse`: the component and its
  sanitizer stay as they are for every other surface. A middle-click, and a click in the Library's
  reader (embedded, no cell beside it), are left to the browser.

## Not here

- Other `MarkdownProse` surfaces (chat view, release notes, skills) keep their links as they are:
  they have no cell, so no cwd to resolve against and no pane beside them.
- The sanitizer and the `target`/`rel` set on every link stay: a click that is not a file link, a
  middle-click or a disabled script still lands where it does today.
