# feat: the burner in cell headers and the folded roster (#4387, item 7)

## Decisions

- **One rule, one mark**: `burnerOf` decides and `BurnerMark` draws, in the roster row, the folded rail, the tiled and
  enlarged cell header, the thumbnail and the shell/launcher header. The flame takes the status dot's place.
- **An open program is not at work.** A shell or launcher reports "working" for as long as it is open, so a burner for
  each would say nothing. It keeps its dot and shows the strong flame alone, when its CPU is hot. This also changes the
  roster row, which lit a burner for them. A command cell reports no slot to the shared header, so its header keeps the dot.
- **The rail draws no number**: it is too narrow. The item's tip and its accessible name say the level and the count.
- **The missed-notification ring stays** around the burner, and its sentence replaces the burner's own words' place in the tip.
- **A session set aside holds its flame still.** The dot that used to pulse is gone from session cells, so the second,
  still copy of the dot colours went with it. Only the strong flame moves, and not under reduced motion.

## Not covered

- Items 5 and 6 of #4387.
