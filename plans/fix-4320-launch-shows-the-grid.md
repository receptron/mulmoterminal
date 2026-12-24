# fix: a terminal launched by hand is shown, not left behind the screen in front (#4320)

A launch from the panel, or a script picked in the palette, only placed its cell. With Collections,
GitHub or another screen in front, the terminal opened behind it and nothing said so.

## Decision

The grid comes to the front, as `openTerminalAt` and `openCellAt` already do. Two exceptions:

- **Something is written in the screen in front** (a reply, an edit). Several of these screens keep it
  only while they are mounted, and leaving unmounts them. The screen stays and a note says that the
  terminal opened behind it. A search box does not count, nor does the launch panel's own form. A plugin's
  fields count: they are in a shadow root, so they are read through it. A screen that stays in the page
  when it is closed (Rooms, Skills, the Library) counts only while it is open.
- **The launch had to wait and the user has gone elsewhere since** (#4290). It starts behind, silently.

## Where

- `src/composables/showLaunched.ts`: the rule, and the note's state. `LaunchedBehindNotice.vue` shows it.
- `src/composables/typingPlace.ts`: `textLeftOutside`, from the fields it already records.
- `useLaunchPlacement` calls it for every launch of the panel, `onRunSpare` for a script.
- The office's chat is the grid in front, so nothing changes there.
- `src/composables/lateRemoteFocus.ts`, `useInertWhileCovered.ts`: a remote terminal has nothing to focus
  until its host answers. The grid does not hand the keyboard back to the terminal that had it meanwhile,
  or the new one would find it in use.
