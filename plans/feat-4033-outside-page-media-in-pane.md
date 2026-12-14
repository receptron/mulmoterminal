# feat: a page or media outside the cell opens in the right pane (#4033, step 1-1)

Part of #4033.

## Problem

A path an agent printed outside the cell's directory opens in the right pane on its own (#3238) only
when it is text. A page, a picture, a PDF, a video or a sound outside the cell is declined by
`tryOpenInPane` and opens in a new browser tab through a one-file grant (#3024). That is the
"opens somewhere else" the issue reports for agent-made videos and HTML.

The pane cannot draw those from the routes it uses for files under its root: the raw route and the
page route serve only the workspace and live session directories (`authorizedServingBase`).

## Approach

The pane shows them through the same one-file grant the tab already gets for the same click. No
route serves anything new, and `authorizedServingBase` does not widen.

- `tryOpenInPane` stops declining an outside file a tab would show (`grantKind`). It is handed to
  the pane by its absolute path, as an outside text file already is.
- When the pane reads an outside file of a kind the grant serves, it asks `/api/files/grant` for the
  file's URL and keeps it as `grantedSrc` (the field that held #3301's symlinked media URL, renamed
  because it now holds a page's too):
  - a picture, PDF, video or sound: the version is still read from the browse route (the base is the
    file's directory, as for outside text), and the media is drawn from the grant URL.
  - an HTML page or SVG: the text is still read and editable as before; the Preview and the
    "open in a new tab" button use the grant URL.
  - an HTML page over the edit cap: shown in its Preview alone from the grant URL, as #4036 does
    for one under the root.
- When the version route reports a version (under the edit cap, not behind a symlink out of the
  folder), it rides on the grant URL as `?v=`, so a re-rendered video or a saved page is fetched again.
  The granted route ignores the query. Otherwise the pane keeps what it drew. A page refused as not
  UTF-8 takes its first version from the 415 itself (the hash of the bytes the text route refused,
  no second read); the version route is only for the later checks, which then re-read it only when it
  changes.
- An outside page or SVG the text route will not hand over (413, 415, a symlink out of its folder)
  shows in its Preview alone from the grant, as the tab did. The granted route serves an SVG or a
  picture through the raw route's size cap, so one over that cap is refused there as in the tab. The page route's `pageUrl` is not used
  for an outside page even when its directory is a live session's: always one file.
- Only the right pane (`canvas-target`) asks for a grant for an outside file. The full screen takes
  its path from the URL, and keeps the raw and page routes' rule for it (an SVG there still previews
  from the raw route when its directory is served). #3301's symlinked media is granted on both.
- A save or flush that had typing arrive while its write was out leaves the buffer dirty, and a
  departure then stays on it.
- A read that lands after the user typed does not replace the buffer: in the same file it stands
  aside for the conflict check, and in the file being left the typing is saved first. A background
  re-check asks nothing while a newer read is out.
- A grant that fails: media says so in the pane; a page keeps its text and has no Preview.
- A remote cell's outside path is not handed to the pane (unchanged): the grant is this server's.

## Not changed

- A page drawn from a grant links to nothing beside it: the grant serves one file, so a relative
  image in the page is a 404, as in the tab today.
- Who may mint a grant, and what it serves.
- The fallback when the pane cannot take the click (no pane, the setting off): the tab, as before.

## Docs

- `docs/file-surfaces.md`: the outside-file section and the grant section say the pane now shows
  pages and media through the grant.
