# fix: a resize forgets that a full-screen agent is scrolled up (#3653)

## Problem

The browser's xterm sees tmux as "the app". On every redraw — a resize, a re-attach — tmux sends the
outer terminal its mouse modes as a reset followed by a set:

```
?1006l ?1000l ?1002l ?1003l ?1006l ?1000l ?1002l ?1003l ?1006h ?1000h ?1002h
```

`guardMouseTracking` forgets the scroll debt the moment it parses the reset (#1547), without waiting
for the set. So after any resize:

- a submit no longer puts a scrolled-up agent back at its bottom (#1546), and
- the conversation button (#3650) disappears while the agent is still scrolled up.

## Fix

Decide on the reset once the write that carried it has been parsed, not inside it. The `l` handler
only notes that tracking was dropped; `term.onWriteParsed` forgets the debt if tracking is STILL off.
tmux's reset and set arrive together, so the debt survives them.

## What stays as it was

- A hand-over spread over separate writes (an app drops tracking, a later app asks for it) still
  forgets: the existing spec `does not replay the debt after a tracking reset with no buffer switch`.
- The buffer-change path (`onBufferChange`) is untouched.
- A pair split across two writes is not promised to survive: xterm parses in time-sliced batches, so
  the reset may be settled before the set arrives. It then falls back to today's behaviour, forgotten.
  Never worse. (A spec for the split case passed idle and failed on a loaded machine, so there is none.)

## Accepted risk

A real hand-over from one app to another inside a single write would now keep the debt, so the next
app could be scrolled by a restore meant for the previous one. It needs two programs to swap the mouse
inside one pty read, which is what tmux's own redraw looks like and nothing else here does.
