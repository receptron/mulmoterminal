# feat: agy's conversation title as the session's name (#3623)

## Why

`/rename` in an Antigravity cell changes nothing on our side: the resume list, the palette, the
cell header, the roster and the recently closed list keep showing the first prompt. agy keeps the
name in `<agy home>/annotations/<conversationId>.pbtxt`, a file no reader here opens.

## What the file holds (measured, agy 1.5.13 on macOS)

- One line, protobuf text format: `title:"..."`. UTF-8 written as-is; `"` and `\` are escaped
  with a backslash (`/rename 日本語 "引用" と\x` wrote `title:"日本語 \"引用\" と\\x"`).
- agy writes it ITSELF after the first reply (an auto title such as "Echo Command Execution"),
  and `/rename` overwrites it. An empty `/rename` is refused by agy and leaves the file alone.
  Nothing in the file tells the two apart.

## Decisions

- **Treated as the session's rename (`customTitle`)**, whichever of the two wrote it — the user's
  call, since the file cannot say. It wins over everything but the memo, as Claude's `/rename` does,
  so agy's own auto title also replaces the first prompt everywhere.
- **Read on every detail fetch, not cached**: the title changes mid-session, which is what the
  `titleCache` next door cannot follow. The file is a few dozen bytes; the read is bounded anyway.
- **Unreadable is not "no name".** Only a missing file clears the name; a read that fails, or a
  file that names nothing usable (agy caught mid-write, an escape naming no character), leaves the
  field out of the response, so the client keeps the name it shows.
- **The resume listing** takes the annotation title over the transcript's first prompt.
- The parser is a pure function of its own file; it unescapes the text-format escapes
  (simple, octal, hex, `\u`/`\U`) as bytes and decodes UTF-8, so a writer that escapes non-ASCII
  as octal (protobuf's C++ default) still reads.
- The roster's `agentTitle` (opening prompt) is unchanged.

## Out of scope

- Telling agy's auto title apart from a user's rename — the file carries no mark.

## Tests

- The parser in both directions: plain, escaped, octal UTF-8, adjacent strings, single quotes,
  missing field, empty, malformed, other fields around it.
- The reader: absent file, bad id, a fixture home.
- The detail route answers `customTitle` for an agy session and follows a change of the file.
- The listing prefers the annotation title and falls back to the prompt.
