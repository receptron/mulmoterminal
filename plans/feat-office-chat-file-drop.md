# MulmoOffice: start from a file dropped into the chat (#4179)

## Problem

The people MulmoOffice is for already have `.xlsx` / `.docx` / `.pptx` files, and the only way in
is to write a request. The office chat (`ChatView.vue`) accepts no file. The terminal does, through
`POST /api/session/:id/drop` (`server/routes/drop-routes.ts`), but that saves into a temporary
per-session folder under `os.tmpdir()` that `reap()` removes, and it needs a running session, which
a first-time user does not have yet.

## Decided with the user

- The dropped file is **copied into the workspace** and kept. The original is not touched.
- Right after the drop, **suggestion buttons for that kind of file** appear. Pressing one puts a
  request naming the file in the message box to edit before sending, like the example cards (#4178).

## What already exists

- **This repo**: `createSaveAttachment` (`server/backends/remoteHost/attachmentStore.ts`) writes
  into the workspace at `data/attachments/YYYY/MM/<id>.<ext>`, atomically, for files sent from the
  phone. `attachment-path.ts` holds the pure naming rules. Today only the phone ingest calls it.
- **MulmoClaude** (the reference host, same workspace on disk): `POST /api/attachments`
  (`packages/mulmoclaude/src/config/apiRoutes.ts`, `server/api/routes/attachment.ts`) saves a
  pasted, dropped or picked file into the SAME `data/attachments/YYYY/MM/` and answers
  `{ path, originalPath, mimeType }`, `path` workspace-relative. Its drop zone is
  `src/composables/useFileDropZone.ts` (Files-only gate, enter/leave counter, a window guard so a
  missed drop does not navigate away).

So the storage and the route both have a counterpart. This change brings the route over and puts
a drop zone on the office chat.

## Design

### Server: `POST /api/attachments`

- **Same path as MulmoClaude, and its `path`, `originalPath` and `mimeType`**, paths relative to
  the workspace. MulmoClaude always sends `originalPath`, equal to `path` unless it converted the
  file (#4182); nothing is converted here, so the two are always equal. Someone running both hosts
  gets files in one place under one name scheme. One field more, `absolutePath`: an office chat can
  be a cell launched in another directory, where the relative path names nothing, so the requests
  name the absolute one.
- Saved into the office workspace (`CLAUDE_CWD`) by the same writer as the phone's attachments.
  That writer names a file by MIME only (an `.xlsx` would become `.bin`), so its byte-writing half
  is split out, the phone path keeps calling it unchanged, and an office upload is named by
  `dropExtension` (the filename's suffix first), as the terminal's drop is. It is keyed by the workspace, not
  a session, so the route needs none. The office chat itself appears only once its session has
  started, so that is when a drop works; before that the screen is the starting terminal, whose
  own drop is unchanged. A pre-session upload surface is not part of this change.
- **Body: raw bytes with the filename in a header** (the drop route's contract, `common/dropUpload.ts`),
  not MulmoClaude's JSON `dataUrl`. Deliberate divergence, said in a comment and in the PR: base64
  inside JSON inflates by a third, and this server's JSON parser is capped at 25mb
  (`server/routes/app-routes.ts`), so office files would be capped near 18MB. Same cap as the drop
  route (`MAX_DROP_BYTES`).
- Errors as HTTP status, matching the drop route: 413 too large, 400 no body, 500 could not save.
- No PPTX-to-PDF companion (MulmoClaude converts with LibreOffice). Left out, see *Out of scope*.

### Client: drop onto the office chat

- A drop zone over the office chat only (the terminal keeps its own drop). Ported from
  MulmoClaude's `useFileDropZone` rules: react only to drags carrying `Files`, count enter/leave so
  crossing children does not flicker, and guard the window so a missed drop does not open the file
  in place of the app.
- **A "choose a file" button** for keyboard users and anyone who does not drag: in the empty chat's
  examples. It clicks a hidden file input kept in the document, as MulmoClaude's does. Not beside the message box: `ChatView.vue` is at its
  file-size limit and `TerminalCell.vue` is on the over-the-limit list, so the feature lives in its
  own components (`OfficeChatDrop.vue`, `useOfficeAttach`) and the cell only places them. A button
  in the middle of a conversation without a drop first is a follow-up.
- One file per drop at first. Several files is a follow-up.
- While uploading, a line in the chat says so; a failure says which of the cases it was (too large,
  could not save, the server is gone), in the UI language.

### Suggestions after a drop

A pure function `dropSuggestions(fileName)` in its own file returns the buttons for the file's kind,
tested across kinds, upper-case extensions, no extension and unknown ones:

| kind | extensions | buttons |
|---|---|---|
| spreadsheet | xlsx, xls, csv, tsv | make a chart / summarise the figures / tidy the table |
| document | docx, doc, pdf, md, txt | summarise / tidy into a report / list the action items |
| slides | pptx, ppt | summarise / rework as a new deck |
| image | png, jpg, jpeg, heic, webp | describe / turn into a table |
| anything else | | one button: "ask about this file" |

Each button puts a request naming the saved path in the message box, never over what the user
typed (the #4178 rule): into an empty box as it is, otherwise after what is there. The wording lives in `src/i18n/office/*` in every locale.

The empty chat's example cards (#4178) get one more line: "or drop a file here".

## Tests

- `dropSuggestions`: every kind, case, no extension, unknown, a name with several dots.
- The route: saves under `data/attachments/YYYY/MM/` of the workspace with an injected clock, the
  response shape, 413 over the cap, 400 without a body, a Japanese filename through the header,
  and a name that tries to climb out (`../`) still landing inside the partition.
- The chat: a drop uploads and shows the buttons; a press fills an empty box and leaves a typed one
  alone; a non-file drag shows no overlay.
- Verify on a scratch server (`verify-mulmoterminal`): drop a real `.xlsx` on Documents' new chat
  and see the file under the workspace and the buttons. The send itself needs a Claude cell, which
  the skill does not start.

## To confirm in review

- The raw-bytes body diverges from MulmoClaude's JSON body; path and response match.
- Whether an agent can read `.docx` / `.xlsx` / `.pptx` well enough is not changed here. Claude Code
  reads PDF and images directly; Office files it opens with its own tools. If that turns out weak,
  conversion (as MulmoClaude does for PPTX) is a separate issue.

## Out of scope

- PPTX-to-PDF conversion, and any other conversion (#4182).
- Dropping several files at once.
- Dropping into a remote cell's chat (the office runs on this machine's workspace).
- The terminal's drop (unchanged).
