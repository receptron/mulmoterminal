# feat: the burner in cell headers and the folded roster (#4387, item 7)

## Decisions

- **One mark, a rule for each kind**: `burnerOf` decides for an agent's session, `burnerOfProgram` for a shell or launcher.
  `BurnerMark` draws both, in place of the status dot: roster row, folded rail, tiled and enlarged cell header, thumbnail,
  shell and launcher header.
- **An open program is not at work.** It shows the strong flame alone, while its CPU is hot, and its dot otherwise. Its
  status is not asked: the cell reports "working" for as long as the program is open, while the roster reads the server's
  session record, where it is idle. In the roster, waiting for the user or done (an agent started by hand inside) wins over
  the heat. A command cell is outside the CPU watch, so it keeps its dot.
- **The rail draws no number**: it is too narrow. The item's tip and its accessible name say the level and the count.
- **The missed-notification ring stays** around the burner, and its sentence replaces the burner's own words' place in the tip.
- **A session set aside holds its flame still.** The dot that used to pulse is gone from session cells, so the second,
  still copy of the dot colours went with it. Only the strong flame moves, and not under reduced motion.

## Not covered

- Items 5 and 6 of #4387.
