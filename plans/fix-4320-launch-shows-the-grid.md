# fix: a terminal launched by hand is shown, not left behind the screen in front (#4320)

A launch from the panel, or a script picked in the palette, only placed its cell. With Collections,
GitHub or another screen in front, the terminal opened behind it and nothing said so.

## Decision

The grid comes to the front, as `openTerminalAt` and `openCellAt` already do. Two exceptions:

- **Leaving would lose something entered in the screen in front.** The screen stays and a note says that
  the terminal opened behind it.
- **The launch had to wait and the user has gone elsewhere since** (#4290). It starts behind, silently.

### What counts as losing something

Looking for a field with unsent text was tried first and dropped: a plugin's view is in a shadow root and
replaces its inputs, an embedded page reports nothing, and a saved value looks like an unsaved one. So:

- A screen that is only hidden when it is closed (Rooms, Blueprints, Skills, the Library, Overview, ...)
  loses nothing. Its root says so while it is in front, at the `v-show` that makes it true.
- Any other screen is taken to lose something once anything was entered in it since it came in front, or
  an embedded page in it had the keyboard. That is sometimes too careful (a search, a saved form): then
  the note shows where the terminal is, and nothing is lost.
- A change made only by pressing buttons does not count.

## Where

- `src/composables/showLaunched.ts`: the rule, and the note's state. `LaunchedBehindNotice.vue` shows it.
- `src/composables/leavingScreen.ts`: whether leaving can lose something.
- `useLaunchPlacement` calls it for every launch of the panel, `onRunSpare` for a script.
- `src/composables/lateRemoteFocus.ts`, `useInertWhileCovered.ts`: a remote terminal has nothing to focus
  until its host answers. The grid does not hand the keyboard back to the terminal that had it meanwhile,
  or the new one would find it in use.
- The office's chat is the grid in front, so nothing changes there.
