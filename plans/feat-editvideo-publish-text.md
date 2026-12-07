# editVideo: the publish text from its own button (#3891, part 3)

## Decisions (on #3891)

- The publish text starts from a button, not on its own: it is a Claude Code call the user asks for.
- The only text model is Claude Code (`claude -p`, mulmorecast's built-in); without it the button says so.

## How

- mulmorecast's `writePublishTextFor({ inputPath: <name>.edited.mp4 })` reads the edited video's transcript (written
  by the captions step, part 1) and writes `<name>.edited.youtube.md`: title ideas, the description with chapters,
  and tags. It writes the file only once the model's answer passed its checks. It is mulmorecast's whole `publish`
  step, as `mulmorecast publish` runs it: when `<name>.edited.shorts.json` (mulmorecast's `shorts`) is beside it, it
  also writes `<name>.edited.shorts.md`, and with no list it removes a `<name>.edited.shorts.md` left from an earlier
  one. mulmorecast has no entry that writes the YouTube text alone, and both hosts leave the same files this way; the
  card shows the YouTube text only.
- A job per source video, beside the render's: `writing`, then `done` with the file's path and text, or `failed`,
  `cancelled`, `unavailable` (no `claude`). It starts only from a render here whose captions are done (the edited
  transcript exists), and never while that video renders; the done status names the clips of the render it was
  written for, so the card can tell it is of an earlier edit.
- The card: under the caption words, a **Write the publish text** button (Claude Code); while writing, a note and
  **Stop**; when done, the text to copy and its path. Shown only for a finished render of the card's edit.
- The section keeps its own status (`usePublishText`), so the card's view only places it. Asking the server and
  following a running job are shared with the render: `jobClient.ts` (an answer that is not a status, or no server,
  reads as a failed job) and `useJobFollower.ts` (answers applied in the order asked, followed while running).
- Routes: `POST /api/plugin/editVideo/publishText` (`{ videoPath }`) starts, `GET ?videoPath=` reads the status,
  `POST .../publishText/cancel` stops. The job's commands run through the cancellable runner of part 1.

## Not in this part

- Fixing the publish text on the card (mulmorecast has no fix format for it; the file is plain markdown).
- Shorts and their text; the thumbnail (part 4).
