# Muse: be asked and waited on, and review (#3375)

## Goal

With muse's last turn readable (#3791), lift the two refusals that existed only because it was not:

- `liveTurnReader` (`server/session/live-last-turn.ts`) refused a muse session, so
  `waitForSessionReply` answered "cannot be read yet" for a background chat running muse.
- `REVIEWER_AGENTS` (`common/reviewSettings.ts`) left muse out, so `review.reviewer: "muse"` was
  dropped by the schema.

## Why it works for muse now

Both paths poll `sessionLastTurn` and decide "answered" with `answersOurSend`: the recorded prompt
must end with the text that was sent, tag included. The send is a bracketed paste. Measured on muse
1.4.25: a 14-line, 831-character paste ending in `[sendToSession <nonce>]` is recorded whole as the
run's `started.prompt`, and `answersOurSend` matches it.

A reviewer is started as a new session with its first prompt, which muse accepts (it refuses one
only on a resume).

## Changes

- `liveTurnReader` refuses only a session that is not an agent (a shell).
- `REVIEWER_AGENTS = TERMINAL_AGENTS`.
- The `reviewer` lists in the config guide (en/ja) and the `mulmoterminal-config` skill name muse.
- Specs: the schema accepts `reviewer: "muse"`; the ask route's refusal test uses a shell.
