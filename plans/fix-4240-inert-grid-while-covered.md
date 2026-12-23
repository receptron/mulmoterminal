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

## Checked against the issue's questions

- A cell shown beside a collection is teleported out of the grid's element, so it is not inert.
- The launch panel and Settings are outside that element too, and are drawn over the full-screen views.
- `inert` does not change a terminal's size or its connection.

## Left out

- The hold for an issue started from the board (`behind`) stays: it also keeps a cell from counting as enlarged by the
  user, and holds a remote terminal that attaches after the grid is back.
- A page loaded on a full-screen view and then left for the tiled grid has no terminal with the keyboard until one is
  clicked: none had it before.
- #4239 (a remote cell taking the keyboard late on the grid itself) is another case.
