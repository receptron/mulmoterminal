# The screen tabs without a Grid tab (#3619)

## Problem

The strip under the toolbar (#3575, #3600) started with a **Grid view** tab. User feedback: it should not.
The toolbar already has the **Grid view** button, highlighted while the grid is in front, and the
`screen-toggle` key goes between the last screen and the grid, so the tab was a second copy of both. It
also read as if the grid were one of the screens, though the strip only appears while a screen is over it.

## Decision

- The strip lists the screens opened, nothing else. Back to the grid: the toolbar's **Grid view** button,
  the `screen-toggle` key, or closing the last tab (unchanged).
- `showTerminals` stays inside `useScreenTabs.ts`, where closing the last tab still uses it, and is no
  longer exported.
- Tabs are separated by a right border instead of a left one, since no tab sits before the first.
- `docs/guide/{en,ja}/features.md` says the grid has no tab. The dated 13.12.0 page keeps its picture
  of the strip as it was on that day.
