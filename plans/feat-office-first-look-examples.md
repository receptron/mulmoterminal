# MulmoOffice: a first visit and a new chat show examples to start from (#4178)

## Problem

The example cards (`OfficeGuide.vue`) are drawn only in Documents and Collections. The first look
(`OfficeBar.vue`, `onMounted`) sends someone with neither to the chat, and an empty office chat has
only its message box. The person who most needs an example lands where there is none, and every new
chat after that is blank in the same way.

## Decisions (agreed with the user)

1. **Both lists read and both empty → the first look goes to Documents**, where the cards are drawn
   large. A list with something in it still decides first (documents, then collections). When
   neither has anything and either could not be read, the reader stays in the chat: not knowing is
   not "empty", and the chat now has the cards too. A documents answer that carries no list counts
   as unread. **Anything the user does while the lists are read** — a key, a press, the start of IME
   composition, anywhere in the page — keeps them where they are (`watchUserInput`,
   `src/composables/userInputSince.ts`), or text put in a box by other means such as a paste. This is a rule of what is PERMITTED to move them (nothing
   at all happened) rather than a list of actions that count as a choice: review found that list
   one action short three times running (typing, IME composition, the terminal button). It also
   keeps a few readers in the chat who merely clicked somewhere, which is the old behaviour.
   The rule moves into a pure function, `firstOfficePlace` (`src/components/officeFirstLook.ts`),
   so each case is tested without mounting the bar.
2. **An office chat with nothing said and nothing sent shows the document example cards**, through
   the chat's existing `start` slot. `ChatView` passes `empty` to the slot so a message that was
   sent and has no turn yet does not leave the cards up. Choosing one puts its request in the
   message box, which is what choosing one in Documents leads to. The cards show only while the
   box is empty and nothing is being composed in it, so a choice never replaces typed text, and the
   box takes the focus. Nothing remembers that a message was sent: a cell mounted anew in the
   seconds before the first turn is read may offer them again. That remounted view shows no echo of
   the message either, so the cards match what is on screen, and they go once the turn is read.
   Remembering it was tried and dropped in review: keeping it right needs the client to see
   conversation boundaries (`/clear` keeps the session id, and an empty `lastPrompt` is a snapshot
   that repeats, not an event), which it cannot reliably do. The wiring is tested by mounting the
   cell in the office (`terminalCellOfficePane.spec.ts`).

## Out of scope

- Dropping a file into the chat (#4179).
- The examples' wording or choice.
