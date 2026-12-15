# #4033 step 3 — a file link in the conversation pane opens in the right pane

## Problem

`renderMarkdownProse` (`src/markdownProse.ts`) sends every link to a new tab. A reply's link to a
file — `[clip.mp4](out/clip.mp4)`, `[a.ts:12](/repo/src/a.ts:12)` — therefore opens a
second MulmoTerminal in a new tab at a path the router does not know, and the file is not shown.

## Change

- `src/composables/conversationFileLink.ts` (pure): an href to `{ path, location }`, or null for a
  URL, an anchor, a network name (`//host/…`) or another host. The destination rule is
  `destinationPath` from the reply strip (`common/replyFiles.ts`), with the strip's network-name
  refusal, so the two decode a destination the same way. Only the pane then reads a trailing
  location off the decoded path; the strip looks the whole candidate up. A trailing `:line[:col]` is the
  place to open at (`locationAfterPath`); a final pair of numbers that is not a place stays in the
  path whole, so its column is never re-read as a line.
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

- The file takes the right pane's slot as a terminal click does; the conversation stays in the pane
  stack underneath, so closing the Files pane (not just the file's tab) brings it back.

## Not here

- Other `MarkdownProse` surfaces keep their links as they are: release notes and skills have no
  cell; the Chat view has one, and is left for a change of its own.
- A `file:` URL or a drive-letter (`C:/…`) destination: the shared sanitizer drops the href before
  the pane sees it, so such a link renders as text, as it did before. Handling them means changing
  the sanitizer every markdown surface shares, which is its own decision. A spec pins that the
  href is absent.
- The sanitizer and the `target`/`rel` set on every link stay: a click that is not a file link, a
  middle-click or a disabled script still lands where it does today.
