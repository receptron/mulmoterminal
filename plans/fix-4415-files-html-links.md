# fix: an external link in the Files pane's HTML Preview opens in a new tab (#4415)

## Problem
#4417 opened the external links of a presentHtml page and left the Files pane out, since the pane took no
message from an HTML page on purpose (#2269). Measured in Chrome on the pane's own route: a
`target="_blank"` link opens nothing, and a link without a target replaces the page inside the frame.

## Decision
The pane now takes one request from an HTML page: open an http(s) link in a browser tab, right after a
user's gesture. That is what the Canvas already allows a page from anywhere on disk. The sandbox and the
CSP stay as they are, and the Markdown wire, which can open another file, still does not hear an HTML page.

## Fix
- `sendHtmlDocument` appends the link reporter itself, so the page route and a one-file grant (a page
  outside the cell's folder) send it as presentHtml's mounts do.
- The script goes out in the encoding of the page's byte order mark: a UTF-16 page showed a UTF-8 one as
  garbage at its end. The remote byte proxy reads the page by the same mark.
- `src/utils/htmlPageLinks.ts`: the host side, lifted out of `presentHtmlView.ts` and used by both.
- `useFilesPreviewWire.ts`: listens to the frame for links only while an HTML file is in it.

## Left out
- `target="_blank"` in a page opened in a tab of its own: there is no host to ask, so it is a decision
  about the CSP.

## Spec
- The pane: answers and opens for an HTML page; not without a gesture, for another window or scheme, or
  while another kind of file is shown; a page still reaches nothing on the Markdown wire.
- The page route and the grant: the page's bytes, then the script.
- The stream: the text after the file is in the file's encoding.
