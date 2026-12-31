# fix: tell the agent why a GUI tool call was refused (#4422)

## Problem
The dispatch route answers a refusal with `{ error }` and a status. The broker threw on the status and
dropped the body, so the agent and the call history got `responded 400` alone.

## Fix
- `server/mcp/dispatch-failure.ts`: the reason out of the body, or null, and the message made of it.
- `server/mcp/broker.ts`: the tool dispatch reads the body of a refusal. Its artifact paths are written as
  in a successful reply (`agentNarration`). The two other posts the broker makes are its own, not the
  agent's call, and keep the status alone.
- The call still fails the way it did: a thrown error, with a longer message.
