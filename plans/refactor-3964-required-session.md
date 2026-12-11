# refactor: one guard for a request body's session (#3964, part 3 of 3)

## Problem

jscpd (code scanning alert #282) flags the same block in two routes:

- `server/backends/remoteHost/routes.ts`: `POST /api/remote-host/reconnect`
- `server/backends/hostGateway/remotePhoneLinkRoutes.ts`: `POST` of the remote phone link

Both read `req.body.session` when the body is a record and the value is a string, and answer
`400 { error: "session is required" }` when it is empty or missing. No other route reads a body's
`session` (the office routes read `sessionId`, a different field with its own handling).

## Change

- `server/routes/requiredSession.ts`:
  - `bodySession(body)`: the rule, pure.
  - `requireBodySession(req, res)`: answers the 400 and returns `null`.
- Both routes call `requireBodySession` and return on `null`. Each route's own order is kept, so
  the reconnect route still runs its origin guard first.

## Behaviour preservation

- The old block was copied verbatim into a throwaway harness and run beside the new one over
  generated bodies. The comparison covered:
  - the value returned, plus the status and JSON sent;
  - bodies that are absent, primitive, arrays, null-prototype objects, and objects carrying
    `session` on the prototype or as `__proto__` data;
  - session values covering every primitive, the empty string and whitespace.
- The result was no differences. A mutated new side (trimming the session) did show differences.
- Kept from the harness: `test/server/routes/requiredSession.spec.ts`, which pins the accepted and
  rejected body shapes and the 400. Break-verified: coercing a non-string session turns it red.
