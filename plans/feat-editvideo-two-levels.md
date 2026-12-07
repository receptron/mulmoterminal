# editVideo: a simple card by default, a detailed level for experienced editors (#3892, part 1)

The goal (#3891, #3892, #3893): editVideo edits on its own, and the card is where the user checks
and fixes the result. A first-time user should see only what finishing needs. Someone used to an
editor like Premiere should find the controls they expect.

This part adds the two levels and the transport keys. The waveform is part 2, a separate PR: it
needs a server route, and it can be reverted on its own.

## Levels

- **Simple** is the default. It shows:
  - the preview and the play / seek row;
  - the auto-edit status and the transcript (cut or restore a line, fix its text);
  - undo / redo, back to the agent's version, and send.
- **Detailed** adds:
  - the clip tools (split, move, delete);
  - the timeline and its hint;
  - the clips list and the text editor;
  - the in / out buttons.
- A switch in the toolbar chooses the level. It is remembered per browser in `localStorage`
  (`editVideoLevel`), like the board's open-work switch. Blocked storage still switches for the
  page.
- A level only hides controls. Every key works at both levels, and the edit is the same at both.

## Keys (while the card has focus, outside a text field)

| key | what it does |
|---|---|
| Space | play / pause. Left to a focused button, which presses it. |
| L | play forward. Pressed again while going forward, faster: 1x, 2x, 4x. |
| J | play backward, the same steps. |
| K | stop. |
| Left / Right | one frame back or forward. Left to a focused control: the timeline's handles, the seek bar. |
| I / O | mark in / out at the play head. |
| Delete / Backspace | cut the marked range, when both marks are set. |

- **Backward play.** The browser's player cannot play backward. While going backward, the card
  pauses the video and moves the play head back on each animation frame. That gives a jumpy
  picture, which is enough to find a place.
- **Forward speed.** The rate multiplies the clip's own speed (`playbackRate = speed x rate`).
- **One frame.** The page cannot read the frame rate, so one frame is 1/30 s.
- **The marked range** is in the edit's time. It may cross clips.
  - Each clip it crosses loses only its own part. Unlike `cutSpan`, a source span played by
    another clip elsewhere is kept.
  - The last clip is never removed.
  - The cut is one undo step. Afterwards the marks clear and the play head goes to where the
    range began.
  - The edit holds source times in 0.01 s steps, so each end of the cut lands on the nearest
    step of the source: off by at most half a step at each end, which a slow clip stretches (at
    0.25x a step is 0.04 s of the edit). A range shorter than a step would round to nothing, so it
    cuts the one step it starts in. The spec bounds the error at one step per crossed clip.
  - The marks are times in the edit as it is. When the clips change (any edit through `change`,
    the whole video settling, undo / redo) they clear. A change to the text only keeps them.

## Pure parts (tested on their own)

- `transportKeys.ts`: a key press, and whether it landed in a field or on a control, mapped to an
  action.
- `shuttle.ts`: the next signed rate after J / K / L.
- `spanEditing.ts`, `cutOutputRange`: the marked range cut from the clips it crosses.
- `marks.ts`, `markedRange`: two marks to a range, or none.

## Wiring

- `useTransport.ts`: shuttle state, the backward loop, frame steps and marks. The card calls it
  with callbacks, so `View.vue` gains wiring only. `View.vue` is near the file-size limit.
- `useEditLevel.ts`: the remembered level.
- `MarkControls.vue`: the in / out / cut buttons and the marked range's times.
