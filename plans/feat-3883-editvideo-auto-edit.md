# editVideo: name a source video and the edit proceeds on its own (#3883)

## What the user gets

Open a video in editVideo with no transcript (Open in editVideo in the file tree, or the agent naming
only the video) and the card starts on its own: it transcribes the video, fills speech the
transcriber skipped, and cuts silences and filler words. The card shows which step is running; when
it finishes, the clips and the transcript appear on it. Then the user corrects:

- **the cut**: as before (trim, split, reorder, delete), plus a button on each transcript line that
  cuts the part the line covers, or brings it back;
- **the transcript**: a line's text can be fixed. The fix is written into `<name>.transcript.json`,
  and **Cut again** plans the cut once more from the corrected transcript.

Captions, telops and rendering are not automatic. Rendering stays with **Send this edit to the agent**.

## Decisions

- **The server runs the job, not the agent.** A transcription takes minutes, longer than one
  request; the card starts a job and polls its status. Jobs are keyed by the video's real path, so
  reopening the card finds the running or finished job. One job runs at a time; others wait.
- **What starts it**: a card whose edit is the whole video (`wholeVideo`) and that has no transcript
  starts the job when it opens, once. A card the agent gave clips is not overwritten; its
  Transcribe and cut buttons start the job explicitly.
- **An existing `<name>.transcript.json` beside the video is used**, not transcribed again.
- **The model is never downloaded silently.** The job needs whisper-cli, ffmpeg and the model voice
  input uses (`large-v3-turbo`, in the workspace's `models`). With the model missing the card says
  so and offers the download through the existing `/api/transcribe/model/download` route, then
  starts once it lands.
- **Language**: a language the user fixed in voice input's setting (`voiceLanguage`); otherwise
  `auto`, so whisper detects it from the audio. The setting's default, the browser's language, says
  who reads the page, not who speaks in the video — and whisper told the wrong language translates
  the speech (measured: Japanese speech came back in English under an `en` browser), which also
  loses the filler words the cut reads.
- **A corrected line is written back into the words**: the words the line covers keep their own
  times where their text is unchanged; the changed middle becomes one word spanning the words it
  replaces. Filler detection reads words, so a correction reaches it.
- **The agent's tool path is unchanged** (`autoCut`, `transcriptPath`). The Transcribe and cut
  buttons now start the server job instead of typing to the agent.

## Pure parts, tested on their own

- the job's status as the card reads it, and its guard (`common/editVideoAutoEdit.ts`)
- cutting a source span out of the clips, and bringing it back (`plugins/editVideo/spanEditing.ts`)
- a corrected line written into the transcript's words (`plugins/editVideo/transcriptCorrection.ts`)
- the job's steps with injected tools: existing transcript, transcribe, cut, failures
  (`server/backends/media/editVideoAutoEditJob.ts`)

## After the first review

- **Line fixes write only the transcript beside the video** the card names (`videoPath` in the
  request, matched by real path), one fix at a time per transcript, each through its own temp file.
  A transcript the agent wrote elsewhere can still be listed, but not corrected.
- **Routes take regular files only**; a folder is refused.
- **The model download is editVideo's own route** (`/api/plugin/editVideo/model/download`): it needs
  what transcribing needs (`whisper-cli`, `ffmpeg`, `ffprobe`), not voice input's `whisper-server`,
  and downloads into the same shared models folder.
- **A job's clips replace the edit only if the user changed nothing while it ran**; otherwise its
  result is shown and its transcript kept. A line fix that landed after the job started keeps both
  the edit and the fixed transcript: the job's result was computed from the older words.
- **No line fix while a job runs** (the job writes the same transcript): the fix and save buttons
  are off while busy.
- **A fix is offered only for the transcript beside the video** (`transcriptBeside.ts`, mulmorecast's
  `<dir>/<name>.transcript.json` without `node:path`); a spelling that differs only hides the button,
  and the server still checks by real path.
- **A video already transcribed needs only what cutting needs**: a full job with a transcript
  beside the video does not ask for `whisper-cli`.
- **The card drops answers after it closed and answers to an older request.**
