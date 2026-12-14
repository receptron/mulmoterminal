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
- The disk version rides on the grant URL as `?v=`, so a re-rendered video or a saved page is fetched
  again. The granted route ignores the query.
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
