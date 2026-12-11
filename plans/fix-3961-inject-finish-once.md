# fix: an injected response finishes once (#3961)

## Problem

`light-my-request`'s `Response.prototype.end` calls `http.ServerResponse.prototype.end` and then
`this.emit('finish')` itself, so every response made through `test/helpers/appRequest.ts` emits
`finish` twice. A real Node server emits it once. Routes that record something on `finish`
(`server/routes/office-document-routes.ts`) therefore record it twice under test.

Up to 7.0.0 the second emit arrived a turn later (the null socket deferred its write with
`setImmediate`), so `vi.waitFor` usually saw one call and moved on. 7.0.2 writes synchronously,
both emits land before the assertion, and `office-document-routes.spec.ts` fails every time.
#3960 held the package at exactly 7.0.0 for that reason.

## Approach

Make the harness behave like the real server instead of changing routes to tolerate it:

- `appRequest(app)` patches `app.response.end` and `app.response.emit` once per app. A `finish`
  emitted while `end` is still on the stack is light-my-request's own and is dropped; the one
  that remains is Node's, emitted a turn later, as a real server does. Node never emits `finish`
  inside `end`, because a stream's write callback is always deferred.
- Dropping Node's later one instead (the first version of this PR) is wrong: a listener attached
  right after `res.end()` hears a real server's `finish` and would hear none here.
- The app is patched, not wrapped. `inject` recognises an Express app by
  `dispatchFunc.request.app === dispatchFunc` and only then re-parents Express's request/response
  prototypes onto its own, which is what makes `res.end` collect the payload. Wrapping `app` in a
  function loses that, and every response body comes back empty (tried).
- The inherited `end` is looked up on each call, not captured: the re-parenting happens the first
  time `inject` sees the app, after the patch ran, and a captured `end` is Node's own (tried:
  bodies come back empty again).
- Routes stay on `res.on("finish")`; a real server is the authority for how often it fires.

## Verification

- `test/helpers/appRequest.spec.ts` gains "finishes a response once, after end returns, as a real
  server does": one listener attached before `end`, one right after, and none may fire inside `end`.
- Break-verified both ways: removing the `finishLikeNode(app)` call turns that spec and
  `office-document-routes.spec.ts` red; dropping Node's `finish` instead of light-my-request's
  turns the new spec red (the late listener hears nothing). Restoring turns both green.
- `light-my-request` moves to `^7.0.2` here, which is the condition #3961 sets.

## Out of scope

- Reporting the double emit upstream to `light-my-request`.
- `res.on` -> `res.once` in the routes: not needed once the harness matches a real server.
