# feat: a .pptx dropped on the office chat is also saved as a PDF (#4182)

## Problem

#4179 copies a file dropped on the office chat into `data/attachments/YYYY/MM/` as it is. For a
`.pptx` that leaves the agent with a zip of XML it has to take apart itself. MulmoClaude's
`POST /api/attachments` saves a PDF copy next to a `.pptx` (LibreOffice) and answers with the PDF,
which the agent reads directly.

## Decisions (with the user)

- **A `.pptx` gets a PDF copy when LibreOffice is installed**, saved beside it under the same id
  (`<id>.pptx` and `<id>.pdf`), as MulmoClaude's `saveCompanion` does. The answer then has
  `path` = the PDF, `originalPath` = the `.pptx`, `mimeType` = `application/pdf`, and
  `absolutePath` = the PDF, so the suggestion buttons hand the agent the PDF.
- **Without LibreOffice the drop still works**: the answer is the `.pptx` (`path` = `originalPath`),
  as in MulmoClaude. Unlike MulmoClaude, the card says so in one line, and that installing
  LibreOffice lets the agent read the slides as a PDF. The client decides this from the answer
  alone (a `.pptx` whose `path` equals its `originalPath`), so no field is added to the wire.
- **`.pptx` only.** `.docx` and `.xlsx` stay as they are: the agent reads their text and cells with
  its own tools, and a PDF of a spreadsheet loses the cells. `.ppt` / `.odp` are not converted
  either, matching MulmoClaude.
- **A failed conversion is never a failed upload.** No LibreOffice, a non-zero exit, a timeout, a
  missing output or a failed companion write all fall back to the `.pptx` answer, with a warning in
  the server log.

## How LibreOffice is found and run

- Candidates, first executable wins: `soffice` then `libreoffice` in each `PATH` directory, then on
  macOS `/Applications/LibreOffice.app/Contents/MacOS/soffice` (the app's own binary is not on
  `PATH`, and Homebrew's cask links only `soffice`). MulmoClaude probes `libreoffice` only, and has
  a Docker image to fall back on; MulmoTerminal has no such image.
- `soffice --headless --convert-to pdf --outdir <tmp> <tmp>/input.pptx`, through `execFile` (no
  shell), with a timeout, in a fresh temporary directory removed afterwards.
- **A profile of its own per run** (`-env:UserInstallation=file://<tmp>/profile`): a second soffice
  on the default profile hands its job to a LibreOffice already open on the desktop. A fresh
  profile costs a few seconds of start-up, measured on this Mac, against a second or two warm.
- The upload's answer waits for the conversion; the card shows "uploading" meanwhile. The client's
  upload timeout is far longer than a conversion's.

## Tests

- The candidate list (pure) across platforms and `PATH` shapes; picking the first executable one.
- The converter with an injected runner: the arguments (own profile, output directory), the PDF
  bytes it returns, `null` on no binary / non-zero exit / missing output, and the temporary
  directory gone afterwards.
- The route with an injected converter: both files saved under one id and the answer naming the
  PDF; the `.pptx` answer when the converter gives `null` or throws; a non-`.pptx` never converted.
- The card's note: shown for an unconverted `.pptx`, not for a converted one or another file.
- A real LibreOffice run is checked by hand on a running server (CI has none).
