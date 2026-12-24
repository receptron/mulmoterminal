# A remote file's Preview in a tab of its own (#4211)

## Problem

The Files pane's button that opens the Preview in a browser tab was not shown for a file on a remote host, so a long
document there could only be read in the pane.

## Change

- `remotePreviewTabUrl` (`filesPreviewSrc.ts`) is the local tab's URL under the host's byte proxy, which already serves the
  pane's Preview from the same routes. None for an HTML page or a file outside the root: the proxy has no route for them.
- The proxy carries `Accept-Language`, which the document's toolbar is labelled by.
- The proxy points the document's pictures at the host. A tab's document also holds the file's source, for the reader to
  see and copy; that text is left as it is. It is recognised by the toolbar's own elements at the start of the body, with
  no tag inside: a file's raw HTML can imitate the toolbar, and an older remote serves it with none in front.

## Why it is safe top-level

The proxy refuses a response the remote did not sandbox, or sandboxed with more than `allow-scripts`. The tab therefore has
an opaque origin, as the frame does, and is opened with `noopener,noreferrer`.
