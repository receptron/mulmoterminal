# docs: office mode, the chat view's dialog window, and the button to the conversation (#3702)

## Goal

Three things shipped in 15.2.0 that the living reference (README.md, `docs/guide/{en,ja}/features.md`)
did not describe, or described as they were before:

- office mode (#3655): no README entry, `--office` missing from the options, no feature-reference row;
- the chat view's dialogs (#3655): documented as an "Open terminal" button, now a framed window
  labelled Answer here (and Session start while a session starts), with the button kept in the status line;
- the button from the terminal's history to the Conversation pane (#3654, #3659).

## Change

- README: `--office` in Options; an Office mode entry after Chat view; the Chat view dialog bullet
  rewritten and a Session start bullet; the button in the copy-mode paragraph.
- features.md (en, ja): an Office mode row after Chat view; the Chat view and Conversation pane rows updated.

The translated READMEs are short summaries that document none of these, so they are unchanged.
The dated 15.2.0 setup pages are snapshots and are not edited.

## Verification

Each statement was checked against the code: `src/i18n/office/*`, `src/i18n/terminalCopyMode/*` for
the labels, `ChatView.vue` / `TerminalCell.vue` / `dialogPeek.ts` for when the window and the status
line appear, `bin/mulmoterminal.js` for `--office`, and #3655's known gaps for office mode's own grid.
