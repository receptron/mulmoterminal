# feat: the video-edit skill looks at its own result before the user does

No issue yet. Source of the ideas: `petergyang/video-explainer` (MIT), a skill that makes a
1-minute explainer video. Its rendering stack (HyperFrames, a Python venv, headless Chrome, local
TTS) is not wanted here — that ground is MulmoScript's. What is worth taking is how it checks a
render and how it collects feedback. Read on 2026-11-25 from its `SKILL.md`, `reference.md`,
`eval.md`, `scripts/qa.py` and `scripts/review.py`; the skill was not run.

## The gap

`mulmoterminal-video-edit` (#3159) re-encodes and goes straight to `showInPane`. Nothing between
the two looks at the picture. So the user is the one who finds:

- a telop placed off the frame, or over the subtitles;
- Japanese drawn as boxes because `FontName` named a font the machine lacks (the skill warns
  about this and then has no step that would catch it);
- a join whose sound ends before the picture, or a black gap at a cut;
- a sound replaced or mixed at a level nobody measured.

And when the user does find something, they describe it in prose ("the title around 0:12 is too
big"), which the agent turns back into a time by guessing.

## Three parts, each its own PR

Parts 1 and 2 are a change to one `SKILL.md` and nothing else. Part 3 needs a probe first and may
need app code.

### 1. A contact sheet, read before `showInPane`

After every edit that changes the picture, tile the result into one image and Read it:

```sh
ffmpeg -v error -y -i out.mp4 -vf "fps=$fps,scale=384:-2,tile=6x$rows" -frames:v 1 "$work/contact.jpg"
```

- `fps` falls as the video grows, so the sheet stays one readable image: the source uses 2 up to
  75 s, 1 up to 150 s, 0.5 beyond. Ours are often longer than a minute; cap the sheet at about 60
  tiles and derive `fps` from the duration `ffprobe` already reported in step 1.
- For a telop or burned subtitle, a sheet over the whole video shows too few frames of it. Sample
  instead around each cue: one full-size still at the middle of the first cue of each style
  (`-ss <mid> -frames:v 1`). That is the frame that shows tofu, overflow and overlap.
- The skill says what to look for, as questions with a yes/no answer: is any text cut by the edge;
  is any character a box; does a telop sit on a subtitle; is any tile black that should not be.
- A problem found here is fixed and re-rendered before the user sees anything. The sheet itself is
  not shown to the user unless they ask; it stays in `$work`.

### 2. Three measurements, and what they do not cover

All three are ffmpeg/ffprobe one-liners, run after the encode:

| Check | Command | Applies to |
|---|---|---|
| Picture and sound end together | `ffprobe` stream durations, differ by no more than a frame | join, speed, sound replaced |
| No black gap | `-vf blackdetect=d=0.1:pix_th=0.08` | cut, join |
| Loudness | `-af ebur128=peak=true`, read `I:` and `Peak:` | `loudnorm`, music mixed or replaced |

- Each is run only for the edits it applies to. A cut does not need a loudness reading.
- A black stretch that is in the ORIGINAL is not a fault of the edit: run `blackdetect` on the
  source range too and report only what the edit added.
- The loudness check is against what the skill asked for (`I=-16`), within about 1 LU, not
  against the source repo's `-15 to -13` window, which is its own house target.
- The skill states plainly that these measure the container and the levels, and that only the
  contact sheet says whether the picture is right. The source repo makes the same admission about
  its motion check, and that sentence is the part most worth copying.

Also in this PR: a short **Before you show it** checklist at the end of the skill, each line a
yes/no the agent answers — the original is unchanged, the sheet was read, the measurements that
apply passed, the `.srt` / `.ass` were saved beside the video.

Not copied: the source repo's "frozen stretch" liveliness check. It exists to stop a generated
explainer from looking like slides. A talk someone recorded is allowed to hold still.

### 3. Feedback pinned to a time

A page in the pane that plays the result and lets the user leave notes at the moment they are
looking at. Send hands back one line per note — `0:12.4 the title is too big` — through the same
`mulmo-html-submit` channel `mulmoterminal-html-plan` uses, so it arrives as the user's next
message and no server is added. (The source repo runs its own HTTP server on a fixed port and
has the agent poll it. We already have the round trip; do not copy that.)

**Probe before designing anything**, because the whole part rests on it: can a `presentHtml` page
play a video that is a local file? The html-plan skill says the page gets "images or media over
`https:`" and no `fetch`; whether a `<video src>` can name a file under the working directory —
through the files route, with range requests, from the page's opaque origin — is not known.

- If it can: this is a third skill section plus a page template, no app code.
- If it cannot: the choice is between widening what a presented page may load (a containment
  decision — read `docs/file-surfaces.md` first, `presentHtml` and `showInPane` are different
  surfaces on purpose) and adding the note-taking to the pane's own video view, which is app code
  and a larger change. Decide then, with the probe's result in hand.

Either way the notes carry times, not frame images: the agent can cut the still itself
(`-ss <t> -frames:v 1`) and look at exactly what the user was looking at.

## Out of scope

- Generating a video from a topic. That is `presentMulmoScript`.
- A second-agent "fresh eyes" pass. The source repo needs it because the same agent wrote the
  scene code and is judging its taste. Here the agent is checking facts on a frame (is the text
  cut off), which it can do itself.
- Installing anything. The skill keeps asking first.

## Also noticed, not planned here

- The source skill states the token cost at the point of choice ("about 6x the tokens of Motion").
  Our skills that offer a cheap and an expensive path do not. Worth a look across the bundled
  skills, separately.
- It splits a short workflow file from the reference and the checklist. Several of ours are one
  long file. Not a reason to restructure on its own.
- Its craft rules for an explainer (a hook in the first 3 seconds, one visual that changes every
  2 to 3 seconds, cues anchored to spoken words) are relevant to MulmoScript's prompts, in
  `../mulmoclaude`, not to this repository.

## Verify

- Parts 1 and 2: run every new command on generated clips, as #3159 did, including the cases the
  checks exist for — a telop with a font that does not exist (the still must show boxes), a join
  with a silent clip, a 20-minute input (the sheet stays one image).
- `mulmoterminal-skill-eval` can carry this: a task whose telop font is missing, passing only if
  the delivered video has readable text. Run with and without the changed skill.
- No spec changes expected: the skill's name and its place in `BUNDLED_SKILL_NAMES` do not move.
- Release: user-visible, so the release's setup guide mentions it under New features; the feature
  list gains a line only for part 3.
