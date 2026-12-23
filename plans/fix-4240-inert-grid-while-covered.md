# Nothing behind a full-screen view takes the keyboard (#4240)

## Problem

The grid goes on running under every full-screen view. A terminal there focuses itself when it attaches or is enlarged,
and a chat's message box when its terminal window closes. Keys meant for the view in front then go to a session nobody
can see. The Overview took the keyboard back from terminals only; the other views did nothing.

## Change

- `useInertWhileCovered`: the grid's element is `inert` while its route is not the one in front. One rule for every view
  and every way in, in place of `keepKeyboard` in the Overview.
- `inert` is set and lifted as the route changes, before anything renders: a terminal attaching in the patch that shows
  the grid again finds it open.
- `goToGrid` (`gridCover.ts`): going to a terminal, or opening one, from a full-screen view moves the keyboard before the
  route has changed. Those callers lift the cover at once, so they work as they did. It comes back if the navigation is
  refused.
- When the grid shows again the keyboard goes back to where it was in it. If another cell was enlarged meanwhile, that
  one gets it: the cell that had it is out of sight. A control on screen that has the keyboard keeps it.
- When the screen was just closed, that is the only thing that decides: cells that mount or change size in the patch are
  kept from focusing themselves, with the list a sort already uses (`sortEntrantFocus.ts`). When someone went to a cell,
  that cell gets it again if the patch took it away, and only the chat coming back from beside a collection is kept from
  focusing itself: it mounts again, possibly out of sight under an enlarged cell.
- The cell that had the keyboard gets it back when it was mounted again meanwhile, unless it is out of sight. Only its
  terminal and its message box count: keys meant for a note that closed must not reach a session.
- `ChatView` takes the keyboard from the terminal under it when it appears, not only when that terminal is focused later:
  a new session's terminal has it before there is a chat to show.
- The tiled grid's page buttons are outside the grid's element. They are `inert` by the same rule.

## Checked against the issue's questions

- A cell shown beside a collection is teleported out of the grid's element, so it is not inert.
- The launch panel and Settings are outside that element too, and are drawn over the full-screen views.
- `inert` does not change a terminal's size or its connection.

## Left out

- The hold for an issue started from the board (`behind`) stays: it also keeps a cell from counting as enlarged by the
  user, and holds a remote terminal that attaches after the grid is back.
- A page loaded on a full-screen view and then left for the tiled grid has no terminal with the keyboard until one is
  clicked: none had it before.
- A refocus still pending from a zoom made moments before the view was opened and closed again: it goes to the enlarged
  cell, which is on screen.
- #4239 (a remote cell taking the keyboard late on the grid itself) is another case.
