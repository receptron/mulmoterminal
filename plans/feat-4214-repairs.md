# feat: the bottleneck report shows pull requests that had to be repaired afterwards (#4214)

## Goal

Say which pull requests needed repairs after they were merged, and which repairs did not hold, as something to look into. For any
repository `gh` can read, without a clone.

## Shape

```
merged fixes and reverts ─► diff against the merge base ─► replaced lines ─► line history there ─► commit ─► its PR ─► groups
        repairs.mjs                 blame.mjs                repairs.mjs         blame.mjs         blame.mjs    repairs.mjs
```

`repairs.mjs` is pure. `blame.mjs` asks GitHub, and `report.mjs` runs it after the PRs were read, since only then is it known which are fixes.

## Decisions

- **Line history, not matching text.** A first trial compared the text of removed lines with what earlier PRs in the period had added. It
  takes the same sentence elsewhere in a file for the same line and knows nothing from before the period. Line history at the commit the PR
  was based on gives the exact line, since the old side of the diff has the line numbers of that commit.
- **Not the reference in the text.** Descriptions name earlier PRs for many reasons (a backport, a dependency, a comparison), and many repairs name none.
- **One PR before each repair**, of the recent ones the one that wrote the most of the lines, though older code may hold more. So the groups are trees: every repair is in one group, and
  nothing joins two stories by a line they share. The price is that a second origin is not shown.
- **Recent** is `RECENT_DAYS`. Older code is replaced by fixes all the time, and that says little about the PR that wrote it.
- **A share of the lines** (`MIN_SHARE`), counted over all replaced lines, those of older and unknown writers too. Without it, one line
  met on the way ties two unrelated pieces of work.
- **Lines that say nothing are left out** (`telling.mjs`): moved or indented anew, brackets, comments, imports. Lines are compared without the
  comment behind their code. This reads the hunk as text, with no
  parser for each language, so a comment or import that begins and ends outside the hunk stays in, and so does a comment with no
  space before it (`true// old`). A line with fewer than three letters or digits (`i++`, `x = 0`) says too little to be found again, so a fix of
  such lines alone counts as one that replaced nothing. An approximation is enough: the share of the
  lines decides, and the agent opens the PRs.
- **A line that comes back has moved, and so has every other copy of it that was taken out there.** Nothing says which copy came back, and
  choosing one would let the order of the lines or files name the writer. Looked for in the same edit first, then in the file, then in the
  whole change, so a line that only got another comment is not taken for a copy deleted elsewhere. The price is that a real deletion next to
  a copy that moved is missed.
- **PRs with a dependency scope in the title are no repairs** (`fix(deps)`): a new version always replaces the last one. Told by the scope alone. This holds only here;
  `isFix` is as before.
- **Today's titles and labels, also for a past period**, as for every other figure of the report. Asking for each title as it was would give this one
  section another idea of a fix than the rest.
- **A fix is read whole or not at all.** When GitHub leaves out the diff of a file, or a call fails, the fix counts as `unread`; the others go on.
- **No rate of PRs that needed repairs**: the newest have had less time to need one. The shares are of the fixes, whose past is complete.

## Cost

About two requests per fix and a few to look up the commits, a handful at once, for at most `MAX_TRACED` fixes, the newest first.

## Known limits

- It is the order of things, not the cause. The skill has the agent open the PRs.
- A fix that only adds lines has no line to follow. It is counted.
- Code moved to another file belongs to the PR that moved it, and lines put back by a revert to the revert.
- A commit that is in more PRs than one page holds is not looked up. GitHub counts open branches too, so `unread` of a past period can rise later.
- Fixes merged into a branch that was not released yet look the same as others.

## Not here

Who wrote what: the report names changes and not people. How long a bug lived, and tying a fix to an issue reported by a user.
