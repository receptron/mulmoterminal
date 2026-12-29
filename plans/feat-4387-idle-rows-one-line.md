# feat: idle roster rows on one line (#4387, item 4)

## Decisions

- **A setting, off by default** (`cockpitIdleOneLine`): the memo and last reply of an idle row are worth reading to some.
- **Which rows**: status `idle` only. `done` is not idle: it has output nobody has read. The enlarged row shrinks too, since
  its terminal is beside the list and a row that grew when clicked would move the others under the pointer.
- **What the line is**: the header bar itself, with the session's name where the directory was. The issue's sketch drops
  everything but the name; the bar stays because it holds the row's menu, drag handle, PR phase and directory colour.
  The path moves to the row's tip (hover or keyboard focus), ahead of the name, which can be a long
  prompt; the status word to screen readers. A row with no name yet keeps the directory: `CockpitRow.name` is null there, where `title` falls back to "starting…" or "empty",
  and for a plain shell, since every one is labelled the same.
- **Beside `cockpitCompact`, not a third value of it**: an older version would read a non-boolean there as "off". The two
  combine: compact decides the rows that are not idle.

## Not covered

- Items 5-7 of #4387 (stove, "gone quiet", folded roster and cell headers).
