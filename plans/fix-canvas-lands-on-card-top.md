# fix: a Canvas card taller than the pane opens at its top (#3718)

## What happened

The auto-follow ended the pane at `scrollHeight` on every new card. A card taller than the pane,
such as a long `presentForm`, therefore opened on its last lines, with its title and first fields
above the fold.

## Rule

The follow lands on the newest card's TOP, less the pane's top padding, clamped to the end of the
pane. A card shorter than what is left below its top still ends the pane, so short cards behave as
before. This matches MulmoClaude's StackView, which brings a newly selected result to
`scrollIntoView({ block: "start" })`.

The gate changes meaning with it. It used to be "within the threshold of the end", which a reader
on a tall card's top is not, so the next card would not have been followed. It is now a position
relative to the newest card's landing position:

- `landed`: within the threshold of it. A new card is followed and a pane resize re-pins.
- `reading`: further down, inside a tall newest card. A new card is followed; a resize leaves the
  reader where they are, since re-pinning would move them back to the card's top.
- `away`: above it, on an earlier card. Nothing moves them.

When the landing position is the end of the pane, `reading` cannot occur and `landed`/`away` are the
old rule exactly.

## Where

- `src/utils/canvasFollow.ts`: `newestCardLandingPx` and `canvasFollowState`, pure.
- `src/components/GuiPanel.vue`: cards carry `data-canvas-card`; the newest one's top is read with
  `getBoundingClientRect` against the pane, so the pane does not need to become a positioned
  ancestor (which would change what absolutely positioned content inside a card anchors to).

## Tests

- `test/src/canvasFollow.spec.ts`: both functions, including unusable measurements.
- `test/src/components/GuiPanelCollapse.spec.ts`: the follow rewritten for the new landing, plus the
  tall-card case, following from part-way down a tall card, and both resize outcomes.
