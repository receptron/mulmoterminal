# A document tab is named after the document shown last (#4269)

## Problem

A conversation's tab is named after the document opened in it last. The page noted the time an open was answered, so two answers
that arrived in reverse order gave the tab the name of the document shown first.

## Change

The server says when it showed the document (`shownAt` in the answer of `/open`, `OfficeOpenAnswer` in `common/`), taken once the
card is published, and the page notes that time.

- No two answers carry the same time: one in the same millisecond as the last is put after it.
- The page keeps the latest time of a document, so a late answer to an earlier open of it changes nothing.
- An answer that breaks off gives no time. The browser's own clock is not used for it: it may be ahead of the server's.
- A server from before this does not say; the time of the answer is used then, as until now.

## Why not the time of the press

The server can store and show the two cards in the other order than they were asked for. The pane then holds the one asked for
first, and the time of the press would name the tab after the other. The server's time follows what the pane shows. It is also the
clock of a document's `updatedAt`, which it is compared with.
