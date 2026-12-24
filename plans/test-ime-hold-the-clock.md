# test: the IME Enter tests hold the clock still (#4319)

Test-only. `useImeAwareEnter` tells an Enter that confirms an IME candidate from a deliberate one by
the time since `compositionend`. The specs fired the two one after the other and let the real
`performance.now()` measure the gap, so a process held up in between made the Enter a deliberate one.

- `test/support/heldClock.ts`: `holdClock()` stubs `performance.now()` for the rest of the test and
  returns `advance(ms)`.
- Used where a test is about the key right after `compositionend`. The tests about the window having
  passed move the clock by hand instead of sleeping, which also pins the edge of the window.
- `ChatView.spec.ts` stays as it is: its fake timers already hold `performance.now()`.

The window itself is not touched: a longer one would swallow a deliberate Enter in the app.
