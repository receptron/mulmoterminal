# ci: hold the Windows jobs while a pull request is in review (#4209)

## Problem

Jobs on a pull request can wait for a runner longer than they run. Every push queues the full set
again, including the Windows ones, and most pushes in a review loop are superseded by the next one.

## Change

- `windows-pr.yaml`: the `in-review` label skips the Windows jobs. `labeled` / `unlabeled` are
  triggers, so removing the label runs them on the current head without a push.
- While the label is on, `windows_held` fails. `main` has no branch protection and a skipped job reads
  as success, so without it an untested head would look ready to merge.
- `package-smoke (windows-latest)` moves from `ci.yml` to `windows-pr.yaml` for pull requests, so a
  label change does not run all of `ci.yml` again. Its steps move to `.github/actions/package-smoke`,
  used by both. Pushes to `main` and the daily run keep their Windows leg in `ci.yml`.
- `CLAUDE.md` says when to put the label on and take it off.

## Decisions

- **A label, not a draft.** The local review loop stops on a draft pull request.
- **Opt-out, not opt-in.** A forgotten label costs runner time; it never skips Windows silently.
- **Any label change reruns the workflow.** Skipping the jobs for other labels would put a newer
  "skipped" check over a failed one on the same commit.

- **The label goes on after the checks appear.** `gh pr create --label` sends "opened" (no label) and
  "labeled" together; they can start in either order and the later one cancels the other. Seen on this
  change's own pull request. It fails towards running Windows. Reading the labels in a job instead would
  put the Windows jobs behind one more wait for a runner.

- **The merge does not wait for the Windows jobs** once the label is off, as `CLAUDE.md` already says for
  every pull request (#4210).

## Trade-offs

- A Windows-only failure shows up after the last review round, and possibly after the merge, instead of
  during review.
- The held check is red during review, and still needs one short ubuntu job per push.
- `windows-pr.yaml` has no base-branch filter, so the Windows package smoke now also runs on a pull
  request into a branch `ci.yml` does not cover.

## Verification

actionlint. On the pull request: with the label, only `windows_held` runs in this workflow; removing it
runs the Windows jobs on the same head. Whether the ubuntu wait shrinks is measured after merge by
comparing `created_at` to `started_at` per job on days with a similar number of pull requests.
