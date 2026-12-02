# fix: a change found when a turn ends goes to the conversation still writing, not the one that stopped (#3697, one of four)

## What happened

`noteTurnEnded` synced every document the stopping conversation is bound to with that
conversation as the author. When two conversations work on one document and the first to stop
finds new bytes, those can be the other agent's work in progress: they were recorded as the
stopping conversation's own version, and its reply replaced the document's note even when it had
only answered a question. `test/server/office/documents.spec.ts` reproduced it.

## Change

`turnEndAuthor` in `server/office/documents.ts`: the stopping conversation's agent, unless
`finder` (the existing rule for "whose agent is writing this") names another bound conversation in
a turn. With one such conversation the version is that one's; with several it is an agent's with
no session, as `finder` already answers everywhere else.

## Tests

The reproduction: the stopping conversation is told the change was made elsewhere, the note is not
replaced by its answer, and the conversation that did write gets the credit and the note when it
stops.

This is the last of #3697's four review findings. The issue's other open items (a "previous
version" control, deleting a document, a browser check of spreadsheets and decks) are not code
fixes and are not in this change.
