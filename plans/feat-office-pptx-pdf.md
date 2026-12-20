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
  as in MulmoClaude. Unlike MulmoClaude, the card says so in one line: no PDF was made, and if
  LibreOffice is not installed, installing it lets the agent read the slides as a PDF. The same
  answer follows a failed conversion, so the line cannot say which it was. The client decides this from the dropped
  file's name and the existing answer fields (a `.pptx` whose `path` equals its `originalPath`), so
  no field is added to the wire.
- **`.pptx` only.** `.docx` and `.xlsx` stay as they are: the agent reads their text and cells with
  its own tools, and a PDF of a spreadsheet loses the cells. `.ppt` / `.odp` are not converted
  either, matching MulmoClaude.
- **A failed conversion is never a failed upload.** No LibreOffice, a non-zero exit, a timeout, a
  missing or empty output or a failed companion write all fall back to the `.pptx` answer. Each
  failure logs a warning; no LibreOffice does not, being an optional install.
- **Chosen by the saved suffix, not the MIME type** as MulmoClaude does: a browser may send a
  `.pptx` as `application/octet-stream`.

## How LibreOffice is found and run

- Candidates, the first that is a regular file this process may execute wins: `soffice` then
  `libreoffice` in each absolute `PATH` directory, then on macOS
  `/Applications/LibreOffice.app/Contents/MacOS/soffice` (the app's own binary is not on `PATH`, and
  Homebrew's cask links only `soffice`). On Windows `soffice.exe` / `soffice.com` in each `PATH`
  directory (quotes stripped, as `resolve-bin` does), then `%ProgramFiles%\LibreOffice\program\soffice.exe`. MulmoClaude probes `libreoffice` only, and has
  a Docker image to fall back on; MulmoTerminal has no such image.
- `soffice --headless --convert-to pdf --outdir <tmp> <tmp>/input.pptx`, spawned without a shell,
  in a fresh temporary directory removed afterwards.
- **A deadline** (`server/office/runBounded.ts`): `execFile`'s timeout only signals the child, and
  neither stops a child that ignores it nor reaches what the child started (Homebrew's `soffice` is
  a script that starts the real binary). So the child leads a process group of its own; at the
  deadline the group is killed outright (SIGKILL; on Windows `taskkill /T /F`), and the runner
  answers once the child has exited, or a few seconds later at the latest. Only then is the working
  directory removed, so removal does not race the converter. On POSIX a child exiting on its own has
  its group killed too, sweeping what it left; on Windows a pid names nothing once its process has
  exited, so the tree is killed at the deadline only, and what a launcher leaves after exiting on
  its own is not reached. Its stderr is kept only up to a limit, decoded across chunks.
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
