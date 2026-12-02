# fix: a delivery prepared before a document moved does not count as telling the new file (#3697)

## The bug

`contextForPrompt` prepares what a conversation is told, and `delivered()` marks it as told once
the message has reached the conversation. Between the two, another conversation can present a
revision as a new file. `create()` then forgets what every other conversation was told
(`forgetTold`), so each one is introduced to the new file. When the content did not change,
version `n` still has the digest the prepared message named, so the late `markToldAt` sets the
conversation back to told, and it is never introduced to the file the document moved to.

## The fix

Each prepared entry records the file its text names. `markDelivered` marks it only when the
document is still at that file.

When the move also changed the content, the new version is told as a change anyway. The spec
covers both cases.

## Scope

- Only the documents' own context. The office intro's delivery is bound to a conversation
  generation (#3747), and is not about a file.
- `noteTurnEnded` runs inside the queue in one piece, so no delivery can interleave with it.
