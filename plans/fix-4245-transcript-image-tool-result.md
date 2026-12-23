# fix #4245: the conversation pane stops at a large image

## Symptom

When Claude reads a large image (a screenshot of its own UI work, say), the conversation pane shows
the image's base64 as text and nothing after it, the final reply included. Reloading and loading
older turns do not bring it back.

## Cause

All in `server/session/transcript/transcript-view.ts`:

1. `resultPiece` rendered an `image` part of a tool result with `describeValue`: JSON, base64 included.
2. `toolResultRow` capped a result by lines only, and base64 is one line.
3. The turn then exceeded `TRANSCRIPT_MAX_BYTES`, so `clipTurn` spent the budget from the start of the
   turn and dropped every row after the image.

A reload repeats the same cut, and an older page starts before this turn. Several small images in one
turn, or one very long line of text, reach the same state.

## Fix

- An `image` part of a tool result renders as `[image]`.
- `toolResultRow` also caps the encoded size (`TOOL_RESULT_MAX_BYTES`), marking the row `clipped`.
  Codex, Grok, Muse and Antigravity results go through the same function.

## Left out

A turn whose rows exceed `TRANSCRIPT_MAX_BYTES` without any oversized tool result still loses its end.
Changing which rows `clipTurn` keeps is a separate decision.

## Verification

- Specs in `test/server/session/transcript/transcript-view.spec.ts`; the new ones fail against the
  previous code. Two ANSI specs moved from a tool result to a reply, since a tool result can no longer
  reach the reply's byte cap.
- The app on a scratch HOME: a conversation with an oversized image shows `[image]` and its final reply
  in the Library's reader, which is the same pane component a cell opens.
