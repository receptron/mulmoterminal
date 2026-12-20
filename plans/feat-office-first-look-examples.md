# MulmoOffice: a first visit and a new chat show examples to start from (#4178)

## Problem

The example cards (`OfficeGuide.vue`) are drawn only in Documents and Collections. The first look
(`OfficeBar.vue`, `onMounted`) sends someone with neither to the chat, and an empty office chat has
only its message box. The person who most needs an example lands where there is none, and every new
chat after that is blank in the same way.

## Decisions (agreed with the user)

1. **Both lists read and both empty → the first look goes to Documents**, where the cards are drawn
   large. A list that could not be read still leaves the reader in the chat: not knowing is not
   "empty", and the chat now has the cards too.
   The rule moves into a pure function, `firstOfficePlace` (`src/components/officeFirstLook.ts`),
   so each case is tested without mounting the bar.
2. **An office chat with nothing said and nothing sent shows the document example cards**, through
   the chat's existing `start` slot. `ChatView` passes `empty` to the slot so a message that was
   sent and has no turn yet does not leave the cards up. Choosing one puts its request in the
   message box, which is what choosing one in Documents leads to. The cards show only while the
   box is empty, so a choice never replaces typed text. That condition lives in
   `OfficeChatExamples.vue`, tested alone: no spec mounts `TerminalCell` in the office view.

## Out of scope

- Dropping a file into the chat (#4179).
- The examples' wording or choice.
