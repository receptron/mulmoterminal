# Opening a document does not give its conversation a second cell (#4241)

## Problem

Opening a document in office mode goes back to its last conversation. It looked for a cell among the ones office mode shows,
asked the server whether the session was held, and then added a cell without looking at the grid again. A second cell came of
it when the conversation got a cell while the server was asked, and when its cell is one office mode does not show and is not
connected. Two cells of one session take it from each other.

## Change

- `chatHolder` (`officeCell.ts`): the cell of this machine that has a conversation, by its id or the id it runs under. It is
  the lookup the list of chats already did, taken out so that both use it.
- `wentBackTo` (`officeDocuments.ts`) uses it once the server has answered, before what the answer says is considered: a cell
  that connected meanwhile makes the server say the session is held.
- `openOfficeChat` looks as well before it adds a cell, for a list drawn before the cell came.

## When office mode has no chat for the cell

A cell with a custom agent, or in another directory. That cell is left alone, and the document opens where it does when
its last conversation cannot be gone back to: another conversation about it on screen, else the one on screen when nothing was
said in it, else a new one when there is room. It is what already happened for another agent's cell: enlarging it would show a terminal where a chat is promised.

## Left out

A cell that is shown is not opened again when its session has stopped. Going to a conversation on screen never did that, from
the documents or from the list of chats.
