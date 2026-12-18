# Download a file from the Files pane (#4127)

## Problem

A file shown in the Files pane cannot be brought to the device the app is open on. On a remote host's
cell the file is on the other machine and "Show in folder" is not offered; on a phone the file is on
the desktop. The pane already reads the bytes through `/api/files/raw`, through the gateway's byte
proxy for a remote host.

## Server

- `GET /api/files/raw?download=1` answers `Content-Disposition: attachment` and skips the size cap,
  which protects a tab that renders the file whole. Any other value changes nothing.
- The raw route decides this and hands it to `sendRawFile`. The artifact-image and one-file-grant
  routes share that sender and must not gain the parameter, so the sender does not read the query.
- A response closed early destroys its read stream. `pipe` alone leaves the file open.
  A remote host on an older version still does, so the status check asks for one byte, which ends by
  itself. An empty file answers that with a 416, which counts as a file that is there.
- Containment, the sandbox policy and `nosniff` are unchanged; the gateway requires `nosniff` of
  every response and the sandbox of all but PDFs and media.
- `REMOTE_BYTE_ROUTES.filesRaw` forwards `download`.

## Client

- `filesDownload.ts`: one bounded request for the first byte, which answers with the status, then an
  `<a download>` the browser streams to disk. A refusal is JSON, which a link alone would save as if
  it were the file. A file that goes away between the two requests is not covered. The link names no file, so the name is the one in the server's header.
- A row menu entry on files, and a toolbar button while a file under the root is open.
- `FilesPane.vue` is at the lint's line limit, so the outside-file mark moves to its own component
  instead of exempting the pane.

## Left out

- Folders.
- A file outside the root: for the pane, the raw route serves the workspace and live sessions'
  directories only.
- A relative `cwd` (a hand-written `/files?cwd=.`): the tree and the raw route read it from different
  places, so a save is refused rather than taken from the wrong one.
- Unsaved edits: the save is the file on disk, and the button's label says so.
