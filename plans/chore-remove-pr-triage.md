# Remove the PR triage workflow (#4115)

## Why

GitHub now blocks `pull_request_target` on public repositories by default, so
`.github/workflows/pr_triage.yaml` has ended in `startup_failure` on every pull request since
2026-12-02. Allowing it would need a repository Actions policy that re-opens the event; the
maintainer chose to drop the automation instead and close outside pull requests by hand.

## Change

- Delete `.github/workflows/pr_triage.yaml`.
- CONTRIBUTING.md (English and Japanese): remove the "Automated triage" sections, and say an
  outside pull request is closed by a maintainer rather than automatically.
- README.md, `docs/guide/{en,ja}/index.md`: drop "automatically" from the same promise.

## Left as is

- Dated release guides (`docs/guide/*/v*.md`) and `docs/ChangeLog.md` are snapshots of what
  shipped at the time.
- The policy itself (no outside pull requests) is unchanged.
