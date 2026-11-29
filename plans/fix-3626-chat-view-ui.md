# fix: chat view focus on mount and the mid-turn echo (#3626, defects 3 and 4)

The server half of #3626 (defects 1 and 2) is a separate PR.

## Defect 3: focus taken on un-zoom and reload

`ChatView.vue` focused its message box in `onMounted`. The view mounts whenever `chatShown` turns
true, which happens for reasons the user did not choose: un-zooming (every tiled chat cell leaves
the filmstrip at once), a reload (every remembered chat cell), or a session id arriving
(`chatOffered`). The focus landed in whichever mounted last.

Fix: `ChatView` takes `focusOnMount`, and focuses only when it is true. The decision is
`focusChatOnMount` in `src/components/chatFocus.ts`: the cell is the enlarged one, or this mount
is the user's own toggle. `TerminalCell` raises `chatToggledOn` in `setChatMode(true)` and drops it
on the next tick, so it covers only the render that mounts the chat.

Unchanged: the `focusin` redirect that brings a focus landing on the hidden xterm to the message
box. That is the path the grid's own `focusTerminal` calls go through, so a cell the grid chose to
focus still ends up in its chat box.

## Defect 4: a message sent mid-turn disappears

In Claude (the only agent the chat is offered for, `chatOfferedFor`), a prompt sent while a turn
runs is not written as a `type:"user"` record. It arrives as
`queue-operation` and `attachment` (`queued_command`) records (#1748, `prompt-history.ts`). Neither
has a `message`, so `renderRecord` gives no rows for them and `/api/transcript/view` does not show
them at all, not even as `unknown`. The echo was cleared on every transcript change, so it went
away on the next poll.

Two options:

1. Draw the queued records as user bubbles. That means changing the fold in
   `server/session/transcript/transcript-view.ts`, which is the published wire contract the phone
   reads too. It would also have to tell a human's queued prompt apart from the hand-backs and
   task notifications that use the same records (`origin.kind`). Out of scope for a UI PR.
2. Keep the echo until it is answered for. **Chosen.**

The rules are in `src/components/chatPending.ts`:

- The echo is a list (`PendingEcho[]`), so several queued messages all show.
- Each entry records how many user rows already said its text when it was sent, counting earlier
  pending entries with the same text (`seenBefore`). It is retired when the transcript holds more
  than that. Words said earlier in the conversation do not retire it, and two identical sends are
  retired one row at a time.
- Only a read that STARTED after the send can retire an entry (`lastReadBefore`). The screen at the
  send can be older than a read still on its way; a page from such a read only raises the entry's
  baseline to what it already held. Otherwise an old identical prompt in that page would retire
  the new echo (Codex, round 1).
- Every entry is dropped when a turn ends (`turnEnded`: `working`/`blocked` to `done`/`idle`). A
  message absorbed into that turn will never get a row. One held for the next turn opens it with a
  row of its own.
- Stop and a change of session still clear the list, as before.

## Specs

- `test/src/components/chatPending.spec.ts`: counting, retirement, duplicates, several queued,
  non-user rows with the same text, pages asked for before the send, and the full status table for
  `turnEnded`.
- `test/src/components/chatFocus.spec.ts`: the four cases.
- `test/src/components/ChatViewEcho.spec.ts`: the view keeps a mid-turn echo across a transcript
  change and drops it at turn end, shows several queued echoes, is not retired by a read already
  on its way, and focuses only when told.
- `test/src/components/terminalCellChatFocus.spec.ts`: the cell's wiring. The toggle focuses a tiled
  cell; the same cell's chat coming back after an un-zoom does not; a remembered chat focuses on
  first mount only in the enlarged cell. Each goes red when the flag is never raised, when it is
  never lowered, or when the prop is always true.

## Not exercised

There is no live Claude cell under a scratch HOME here. Nothing has checked a real mid-turn send's
transcript in the running app, or the real un-zoom/reload focus in a browser.
