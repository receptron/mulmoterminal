# feat: the bottleneck report shows files that change together (#4207)

## Goal

Name the pairs of source files that have to be changed together though no code says so, as something to check.
From the merged PRs the report already reads, for anyone's GitHub repository, with no extra request.

## Shape

`coupling.mjs` is pure and takes the measured PRs. `report.mjs` puts its result beside the figures, as it does for the
conversations: wiring it into `figures.mjs` would make the two import each other.

```
merged PRs ─ small enough ─ source files ─► pairs seen together ─► beats chance? ─► different folders first ─► evidence
```

## The measure

- **Share**: of the PRs that touch the less changed file, those that also touch the other. A pair needs several PRs
  together and at least half, since the claim is "changing this one usually means changing that one".
- **Low end**: `wilsonLow` of that share, as for `bugs.files`. It ranks the pairs.
- **By chance**: an estimate of what the share would be if nothing tied the two files. The other file's plain frequency is
  not enough: a file can be mostly in wide PRs, and two such files meet there without belonging together. So PRs are grouped
  by size, and in each group the files are taken as spread at random over
  as many PRs as really hold them. A PR of one file cannot hold a pair and is left out of this. Up to 7 files a group is one
  size, or two files of the same wide batches look tied. From 8 on a group is up to twice as wide as its narrowest PR: hardly
  two wide PRs have one size, a PR alone in its group says nothing, and with exact sizes throughout most real pairs are lost.
  No grouping knows batches of one size from other PRs of that size; the agent opens the PRs for that.
- **Clearly above chance**: the exact chance, over all size groups, of the files meeting that often or more, multiplied by the
  number of pairs that could have been listed, has to stay small (`LUCKY_PAIRS`). A plain 95% interval per pair would list a
  share of all unrelated pairs. The pairs counted are all those of the files compared, not only the ones seen together, and
  a file is compared by how often it changed in a PR of several files, which says nothing about its pairs. It treats both files alike.

Both the plain frequency and the uncorrected test failed the generated repositories in the spec, which have many PR shapes and no
real pair; the measure above passes them, and still finds a pair planted in each.

## Which PRs

- Large PRs are left out by `MAX_FILES`, counted over all files and not only source files, so that anyone can see it on GitHub.
- A PR marked `cut` is **not** left out for that: most often its comments, commits or checks were cut and its files are all there, and
  a busy repository would lose nearly everything. `MAX_FILES` is below the number of files read of a PR, so a PR
  whose file list was cut is always over it, and "touched only one of the two" is never said of a partial list.
- PRs without a source file do not count, or every pair would look rarer than it is.

## Reading it

Pairs in the same folder are marked and come last. Each pair has the newest PRs that show it, the days they span, and the
fixes that touched only one file, per file. Work is bounded by `MAX_FILES` per PR, and the output by a fixed number of pairs.

## Known limits

- PRs are taken as independent. A feature built in a run of PRs pairs its files for that run only; `overDays` hints
  at it, and the skill tells the agent to open the PRs.
- Files that always change with a third one are paired with each other too.
- A renamed file is two files, and a deleted one can still be listed.
- Two files changed only a few times each cannot be told from luck in a busy repository, so they are not listed.

## Not here

Who owns a file, coupling between repositories, and groups of more than two files.
