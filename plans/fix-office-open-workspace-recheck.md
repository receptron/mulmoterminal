# fix: opening a document does not land in a conversation once the workspace has changed (#3697, one of four)

## What happened

`useOfficeDocuments().open` checks that the workspace is still the one it started on after
looking for an unused conversation, but not after `newConversation`, which waits for the new
cell's session (up to its timeout). The workspace comes with the config and can be read again
meanwhile. When it changed, the document was still opened into the conversation started for the
old workspace. `test/src/composables/officeDocuments.spec.ts` reproduced it: `open` answered
"opened" and posted the open.

## Change

`open` rechecks the workspace after every await that precedes posting the open, through one local
`stillOn()`, and answers "failed" when it moved.

## Tests

The reproduction above now answers "failed" and posts nothing; removing the recheck after
`newConversation` makes it fail.

The other three findings in #3697 are not in this change.
