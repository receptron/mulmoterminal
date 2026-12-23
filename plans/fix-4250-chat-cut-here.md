# fix #4250: the office chat does not mark a shortened row

## Cause

The server sets `clipped` on a row it cut, and `chatPage.ts` keeps it, but `ChatView.vue` drew only the
row's text. `TranscriptPane.vue` shows a mark after such a row.

## Fix

- `CutHere.vue` is the mark, used by the pane and the chat.
- The chat shows it after a clipped user, assistant or tool row. For a tool row it is inside the block,
  so it is seen once the block is opened, as in the pane.
- The chat does not draw `unknown` rows, but when a cut lands on one, what was said after it is missing,
  so the mark is drawn alone. An interruption is drawn as "Stopped", with the mark after it when it is cut.
- `ChatToolBlock.vue` is the chat's tool block moved out: `ChatView.vue` was at the lint limit on file
  length. What it draws is unchanged but for the mark.

## Left out

The phone draws its own view, in another repository.
