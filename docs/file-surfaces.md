# The file surfaces, and why they are allowed different things

Four surfaces in this app put a file on screen, and they do **not** share a containment rule.
The differences are deliberate and were each argued separately, but until now they were argued in
four different files — so the only way to know that opening a `.md` in the right pane and opening
the same `.md` at `/files` are different acts was to read all four.

This page is that comparison in one place. Read it before moving a renderer between surfaces, or
before "unifying" two of them.

## The rule in one line

**How far a surface may reach is set by WHO chose the path, not by what it renders.**

A directory the user zoomed into is a narrower claim than a path a browser put in a query string,
which is narrower again than a path an agent the user launched asked for by name. The renderers
differ as a consequence of that, not as a design of their own.

## The four, widest containment last

| surface | root | what it may reach | who chose the path |
|---|---|---|---|
| **Right pane** (`TerminalGrid` → `FilesPane`, `canvas-target` set) | the directory of the cell it is on (the enlarged one, or the tile that opened it) | that directory's subtree | the user, by zooming a cell, opening the pane from its menu, or clicking a path that cell printed (#3238) |
| **One file in the right pane** (an outside path clicked, #3238) | none of its own: the file's directory is the base the browse routes are handed | what the pane offers of that one file — its text, its Preview, a save; no listing, no tree, no history. The routes under that base answer as they do for the full screen | the user, by clicking a path the cell printed |
| **Full screen** (`/files?cwd=`, `FilesOverlay` → `FilesPane`) | whatever `?cwd=` says | that base's subtree | a browser, through a query string |
| **Watched documents** (`containForWatching`) | the workspace + every live session directory | those subtrees | a browser, checked against roots the server already serves |
| **`presentDocument` / `presentHtml` / …** (`backends/files/openPath.ts`) | **none** | any file of the right extension, anywhere | an agent the user launched |

### The right pane re-roots; it does not follow a prop

`FilesPane` **never watches its `cwd` prop** (`defineExpose`'s contract, FilesPane.vue): reacting
to it would discard a buffer the host may still be asking the user about. The host calls `reload`
when the root changes and it has already cleared that with the user. `TerminalGrid` re-roots the
pane to the cell it is on — the one being zoomed, or on the tiled grid the tile whose menu opened
it or whose printed path was clicked (#3238) — which is why the right pane is bound to a directory
the user picked by zooming a cell, opening the pane from it, or clicking in it.

### A file outside the cell opens in the pane on its own

A path an agent printed can be outside the cell's directory — absolute, `~/…`, or `../` climbing
out. Clicked, a text file there (Markdown, JSON, a table, source, or a type a tab would only
download) opens in the right pane **on its own** (#3238): its tab path is absolute, and every request
the pane makes for it is built by `browseQuery` from the file's own directory and name
(`src/components/filesOutsidePath.ts`), so it is read, previewed and saved against that directory
with the same conditional write and 409 as a file under the root. An absolute `cwd` that is no
longer a directory is refused by the read routes as by the write routes (`readBase`,
`server/files/files-browse.ts`), never read as the default workspace — a same-named file there
would otherwise be served under the vanished file's name. The tree does not move, the file
has no row in it, and the pane offers none of the root's extras for it — no History or Changes (the
root's git), no entry among the folder's recent files, no link out of its Preview.

Who chose it is what sets the reach: the user, by clicking that one printed path. The server side is
the browse routes', whose base is an input exactly as for the full screen — the pane sends the file's
directory, as a tab opened from the same click already did — so this adds a surface for a choice
already available, not a wider base. A page, an SVG, a picture, a PDF or media outside the cell opens
the same way (#4033), but the pane draws those from the one-file grant below rather than the raw and
page routes, asked for the same path the same click would have opened a tab on
(`src/composables/outsideGrant.ts`). Media is shown from it; a page or SVG keeps its text in the editor
while its Preview and its tab use it, and one the text route will not hand over (too large to edit,
not UTF-8, behind a symlink out of its folder) shows in its Preview alone, as the tab did — an SVG or a
picture still within the raw route's size cap, which the granted route applies too. Always the
grant, even when the file's directory is a live session's that the page route would serve: one file,
so a relative image beside a page does not load, as in the tab. When the version route reports a
version (under the edit cap, and not behind a symlink out of the folder), it rides on the URL as
`?v=`, which the granted route ignores, so a rewritten file is fetched again; otherwise the pane keeps
what it drew. A grant that fails leaves media saying so and a page with no Preview. Only the right
pane asks for an outside file (`canvas-target`): the full screen takes its path from the URL, not a
click, and keeps the raw and page routes' rule for it (#3301's symlinked media is granted on both). A remote
cell's outside path is never handed to the pane, since a grant is this server's.

### The last reply's files are a list, not an opener

Above the open file, the right pane lists the files the cell's last reply names (#4033): its markdown
link targets and the paths the terminal would link, resolved against the session's directory and kept
only when a regular file is there. The server reads the reply from the agent's own log
(`/api/transcript/last-turn-files`); the app names a session, and relative names resolve against that
session's directory unless a `?cwd=` names another, as on the other session routes. Only names of a
local shape are looked up — a relative name or an absolute path of the platform's own form, checked
after decoding — so one written as a network path (`//host/…`, `\\host\…`), a Windows device name
(`NUL.txt`, `C:\x\con.md`, by the file API's own rule), or a POSIX name holding a backslash (which
the pane would open as a different file, as would one in a folder named `~`) is not, since nobody has
clicked yet. Only the reply's head is read: marked's inline lexer finds its links a line at a time, as
the renderer reads a link, and the rest is read raw, as the terminal shows it. A link spanning lines or
written as a reference is read as text, since marked's block lexer is superlinear on nested lists. A symlink the filesystem redirects is followed,
as by every other read here. Nothing opens by itself — a
reply is the agent's choice, and opening is the user's. The strip appears only once the pane has moved to
that cell, so a re-root that could not be saved out of shows no other cell's files. A click goes where a click on
the same printed path goes (`tryOpenInPane`): under the cell as a relative path, outside it on its own as
above. Local cells only, for the reason above.

### The full screen takes its base from the URL

`browseBase` reads `?cwd=` and uses it as the base, falling back to the server's default cwd. It
is **not** checked against the saved projects or any other list. The gate is `resolveContained`,
which stops `path` escaping that base — lexically and through a symlink — and nothing narrows
where the base itself may point.

So the full-screen view is not "the right pane, bigger". It is the surface where the *base* is an
input.

### `presentDocument` has no containment root, on purpose

`backends/files/openPath.ts` says so in its own header, and names the reason: a tool-call path came from
an agent the user launched, while a channel name is a string a browser chose. It also points at
its opposite — `backends/files/fileOps.ts` exists to **confine** a plugin to one directory. Two modules,
opposite purposes; do not reach for one when you mean the other.

The rules themselves live in `@mulmoclaude/core/files` (`byPath.ts`), shared with MulmoClaude so
one tool call cannot mean two different things in the two apps.

## Why the same `.md` renders differently, and why that is not a bug to "fix" in isolation

The right pane can open a document **on the canvas**, which mounts the markdown plugin's view: an
in-app Shadow DOM component that registers marked extensions and renders mermaid, maths and the
rest. The full-screen view has no canvas to open into, so a `.md` goes to the **preview**, which is
an iframe served from `/api/files/browse/md` and built by a **`marked` of the server's own, with
none of the plugin's renderers** — it drops a YAML front matter block, points relative images at
the raw route, numbers code blocks for the copy button, and the embedded document hands external
link clicks to the pane. Maths is typeset by that same server (#3017), below.

The right pane can also hand the open document to a **tab of its own** — the header's open-in-new
button (#3238). The URL it builds names the pane's root and the file's path under it, so the tab
opens on what the pane was showing. It is the pane's choice of directory that sets that reach, not
the URL: the browse routes accept any existing directory as `cwd`, as they do for the full-screen
view, so a tab URL edited by hand reaches what that view would. An HTML page or an SVG has no
rendered document, so its tab is the file itself, from the route its Preview uses (#4033): the page
route or the raw route, whose base is the workspace or a live session's directory as below, and
which send it under the same sandbox CSP — or, for a file outside the root, its one-file grant.

For a file on a remote host the tab is the same document through the byte proxy
(`/remote/<id>/bytes/…`, #4211), which refuses a response the remote did not sandbox, so it
keeps the opaque origin the frame gives it. It can navigate itself, as any tab can. An HTML page and a file outside the root have no
tab there: the proxy has no route for them.

A mermaid fence is the one diagram the preview draws itself (#2991), and how it does so is set by
the sandbox. The preview is served under `sandbox allow-scripts; script-src 'nonce-…'` with no
`allow-same-origin`: that keeps a previewed file's own scripts inert and blocks any external
script that carries no nonce. It does **not** block a `<script type="module">` that carries the
nonce, nor the imports that script makes — a static or dynamic import inherits the importing
script's nonce (measured in Chromium and WebKit; `plans/feat-files-preview-mermaid.md` describes
the probe). What DOES stop an import from this document is CORS: the origin is opaque, so a module
fetch goes out with `Origin: null` and needs `Access-Control-Allow-Origin` on the answer. So the
server serves mermaid's own ESM build under `/api/files/mermaid/<version>/…` with that header
(`server/files/mermaidAssets.ts`), and the embedded document ends with a nonce'd module script
that imports it and draws each fence, folding the numbered code block under the diagram
(`server/files/previewMermaid.ts`). The `…/md` document a new tab opens is served under the same
nonce'd `sandbox allow-scripts` and runs one script of its own — the toolbar that switches to the
source and copies either (#3238, `server/files/renderedTabTools.ts`) — but imports no mermaid, so
there the fence stays a code block.

Maths takes the other road (#3017), because it can: MathJax runs in Node, so `$…$` and `$$…$$` are
typeset to SVG while the server builds the document (`server/files/previewMath.ts`), in both the
embedded and the plain document, and nothing in the sandbox changes. The delimiter rules are the
plugin's own `mathExtension`, so a formula is found where the Canvas finds it. What the plugin does
that this cannot is run DOMPurify — it needs a DOM — and leaving TeX packages out is not a
substitute: `\mmlToken` is in `base` and writes `href`, `style` and colours, and `\color`,
`\unicode`, `\tag` and error titles carry author text into attributes too, and MathJax's SVG
`<title>` holds error text unescaped, which an HTML parser reads as markup inside an `<svg>`. So
MathJax's tree is filtered by what is PERMITTED before it is serialised
(`server/files/mathAttributes.ts`): an element MathJax builds formulas from (`keepMathElement`;
anything else, `<title>` first, goes with its contents), and on it only the attributes MathJax
writes, each in the shape of value it gives them (`keepMathAttribute`). The tests throw markup and
attribute-writing commands at the renderer and check what a real HTML parser BUILDS from the
output — no foreign element, no `on…` handler, no `url(` or `javascript`.

**So "make both surfaces render the same" is a containment decision before it is a rendering
one.** Moving the plugin's renderer to the full-screen view would render a file chosen through a
query string with the machinery built for a file an agent named. The preview's own diagram path
keeps the isolation at the cost of a second rendering path that drifts when the plugin gains a
feature — a trade taken knowingly for mermaid, and again for maths. Both are
defensible; neither is a refactor.

## An external link in an HTML page is opened by the host, not by the page

Neither frame has `allow-popups`, so a page cannot open a tab itself. Every route
that serves an HTML page (`/artifacts/html`, `/htmlfile`, `/api/files/page`, a one-file grant) appends a
script that posts a clicked `http://` or `https://` link to the host, and the host opens it (#4415,
`common/htmlLinkMessage.ts`, `src/utils/htmlPageLinks.ts`). The host is the presentHtml card on the Canvas and
the Files pane in its Preview. The script takes no click until the host has answered it, so a host that
opens no links leaves them as they were, and so does a page in a tab of its own, which has no host. The
page runs its own scripts and can post the same message, so the host opens nothing unless the user has
just acted, in the page or elsewhere in the app.

A browser tab is all an HTML page can ask the Files pane for. What a Markdown document may ask besides,
such as opening another file, stays on the Markdown wire, which does not hear an HTML page (#2269, below).

## An HTML page, an image, a PDF or media in the pane serves bytes, so it takes the raw route's base

(Under the pane's root. One outside it is drawn from a one-file grant instead, above.)

The pane READS text through the browse routes, whose base is whatever `?cwd=` says. Showing an
image, a PDF, a video or an audio file, or rendering an HTML page (#2269, #2674), is different: it serves the file's bytes to the browser,
which the raw route deliberately allows only under the workspace or a live session's directory
(`authorizedServingBase`). So a picture, a PDF, a video or a sound is fetched from `/api/files/raw` (a PDF there is
the one type served without the CSP sandbox, since WebKit draws nothing in an opaque frame, and the
pane's frame adds no `sandbox` attribute for the same reason), and an HTML page from
`/api/files/page/<cwd>/<path>` (`server/backends/files/filesPage.ts`), which authorises its base the same
way and hands anything but the page itself back to the raw route. Neither reaches a file the raw
route would refuse. The page goes out under presentHtml's CSP — an opaque origin and no fetch/XHR,
though images (any https origin, and `'self'`) and the curated CDN list still load — and it is
addressed by path only so that an image it links relatively resolves beside it. A relative
stylesheet or script does not load: the CSP has no `'self'` for them.

Because that page runs its own scripts, the Markdown preview's message wire (`useMdPreviewScroll`)
listens only to a frame a Markdown document was loaded into, and that document gets a frame of its
own (the iframe is keyed by kind): `contentWindow` stays the same object across a navigation, so a
page being replaced by a document could otherwise still speak on the wire in between. A page is
loaded only while its Preview is up.

The frame alone is not trusted either. A Markdown file is not sanitised, and one can navigate its own
frame (a `<meta http-equiv="refresh">`, say) to a page that then speaks from that same window — with
no click, since the Markdown document loads ahead of its Preview. So the pane mints a token for each
document it asks for (`wire=` in its URL), the server writes it into the nonce'd reporter, which
stamps it on every message, and the pane hears only messages carrying the token of the document it
asked for (#2515). A page the frame was navigated to never had it.

A consequence: in the full-screen view on a base that is not a session directory, the text still
opens and the picture, PDF, player or page does not — the same answer the raw route has always given there.

A CSV / TSV table Preview (#2559) is on the other side of this line. Like Markdown it is a document
the server renders from the file's text — `/api/files/browse/table`, escaped cells; as the pane
embeds it (`?embed=1`) under a bare `sandbox` CSP with no script, and in a tab of its own with the
toolbar and the nonce'd policy every tab document has (#3238) — so it takes the browse routes' base
and previews wherever the text opens, the full-screen view included.

## A clicked file outside every served directory gets a one-file grant

The raw route and the page route serve bytes only under the workspace or a live session's directory,
because a GET carries no Origin a cross-site `<img>` or `<video>` could be told apart by. A path an agent
printed and the user clicked can be anywhere, though — a video rendered to `~/Movies`, a report in
another repo (#3024). For those, and only for a type a tab shows (`grantKind`, `common/fileGrant.ts`),
the link provider opens a blank tab, POSTs the path to `/api/files/grant`, and sends the tab to the URL
that comes back (`server/backends/files/fileGrants.ts`).

- **Who may mint:** a POST, so `sameOriginGuard` already limits it to the app's own pages. Same-origin
  code could already read any file through the browse routes; this adds a URL a tab can load, not reach.
- **What it opens:** one file. The token is unguessable and kept in memory until the server restarts
  (or until it is the oldest of a full map),
  and any other name under it — the image an HTML page links beside itself — is a 404.
- **How it is served:** exactly as the raw route serves the same file (`sendRawFile`, Range included),
  or an HTML page under the preview CSP (`sendHtmlDocument`). A spec pins the raw half against the raw
  route itself.

So do not widen `authorizedServingBase` to reach such a file: that would let any site embed it.

The pane shows a page or media outside its root through it too (#4033, above), asked for by the same
click. It uses the same grant for one more case of its own (#3301): a picture, PDF, video or sound whose
path is inside its directory by spelling but behind a symlink that leads out. The browse routes
still refuse it, and their 403 says why with `escape: "symlink"` and the `absolutePath` the server
resolved (`common/symlinkEscape.ts`), set only when the path is contained by spelling and not by
real location. The pane decides from those fields, never from the error sentence, and shows the
file through a grant for that path (`src/composables/symlinkedMedia.ts`) — the server's path, since
the full-screen view with no `?cwd=` has no base of its own to rebuild one from.
Any other refusal, or a text file, stays refused and says so.

## What to check before changing any of this

- **Which surface are you in?** `canvas-target` distinguishes the two `FilesPane` mounts and is the
  only reason one of them can reach the canvas.
- **Did the base move, or the path?** `resolveContained` guards the path. Nothing guards the base
  except the choice of surface.
- **Are you widening who may choose?** A renderer is not the unit of risk here; the path's origin
  is.
