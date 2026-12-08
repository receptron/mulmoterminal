# Gatecrasher: show a repo's access policy in the pane, and check it in review (#3933)

## Goal

[gatecrasher](https://github.com/receptron/gatecrasher) writes an app's intended access policy into
`.gatecrasher/` (`model.json`, `surface.json`, `policy.json`) and audits code against it. Its
judgement stays in its own Claude Code plugin. MulmoTerminal adds the two things a host is good at:

- **B. View** — opening `.gatecrasher/policy.json` in the Files pane previews the policy as a
  role x entity x operation table, the undecided cells, and the validate errors / warnings.
- **D. Review** — `mulmoterminal-review` checks a PR against `.gatecrasher/` when the repo has one,
  so a reviewer in any agent (claude or codex) catches an unmapped entry point or a widened cell.

Out of scope: answering undecided cells from the UI (writing `policy.json`), bundling gatecrasher's
own skills, running gatecrasher's `audit` / `investigate`.

## Prerequisite

gatecrasher is published to npm (0.1.0, after receptron/gatecrasher#8, which stops piped CLI output
being cut short — D reads `cells --json` through a pipe). MulmoTerminal takes it with
`yarn add gatecrasher`.

## B. The policy preview

- `filePreviewKind` gains a `"gatecrasher"` kind, chosen by PATH, not extension: a file named
  `policy.json` whose parent directory is `.gatecrasher`. Every other `.json` keeps the `json` kind.
  `model.json` / `surface.json` stay plain JSON.
- A rendered route `/api/files/browse/gatecrasher`, mounted beside `md` / `json` / `table` through
  `mountRenderedRoute`, so it inherits containment, the theme and the preview tab
  (`TAB_ROUTE_BY_KIND`).
- The route reads the two sibling documents from the same directory, through the same containment
  check as the policy itself (a sibling swapped for a link out is refused, not followed). A missing
  or unparsable sibling is reported in the page, not as an HTTP error: the policy is still shown.
- Rendering uses gatecrasher's pure functions only (`parseDocuments`, `crossCheck`, `buildMatrix`,
  `undecidedRules`), from the `gatecrasher/browser` export, into HTML on the server — the preview
  document runs no script. Every value from the documents is escaped.
- Sections: errors and warnings; the matrix (one table per entity, rows = operations, columns =
  roles, `deny*` for a role default); the undecided cells, each with what `questions` would ask.
- Below the undecided cells, a line telling the user how to settle them (`/gatecrasher:init` in a
  claude cell with the plugin installed). No send-back button in this change.

## D. Review

`server/skills/mulmoterminal-review/SKILL.md` gains a short section: when the repo under review has
`.gatecrasher/`, run `npx -y gatecrasher@<pinned> validate` and
`cells --base <base> --json --fail-on-uncovered` on the head, and report an error, an uncovered
file, or a cell whose decision was widened as a blocking finding. When the gatecrasher plugin is
installed, its `/gatecrasher:review` is the deeper check and the section says so.

## Tests

- `filePreviewKind`: the path rule in both directions (`.gatecrasher/policy.json`, nested
  `a/.gatecrasher/policy.json`, `policy.json` elsewhere, `.gatecrasher/model.json`, case).
- The page builder as a pure function: the shipped example documents, missing / broken siblings,
  hostile strings in ids and condition text (escaped), an empty policy.
- The route: a sibling that escapes the base is not read.

## Docs

README feature list, `docs/guide/{en,ja}/feature-list.md`, and the Files pane section of the guide.
