# feat: run skills on a schedule from SKILL.md `schedule:` (#4015)

## What

A SKILL.md whose frontmatter has `schedule: daily HH:MM` or `schedule: interval N{s,m,h}` runs `/<name>`
on that schedule, in a background session like a `tasks.json` user task. It is listed on the
Automations screen with `origin: "skill"`.

## Two PRs, in order

1. **Core** (receptron/mulmoclaude): move the parsing, scanning, registration and claim into
   `@mulmoclaude/core`, and switch MulmoClaude to use it. Then publish a new `@mulmoclaude/core`
   (the user runs `npm publish`).
2. **MulmoTerminal** (this repo): depend on that version, and register the scopes below.

## Decisions (made, see #4015)

- **Scopes and where each runs.**
  - The user-wide skills (`~/.claude/skills`, or `$CLAUDE_CONFIG_DIR/skills`) and the workspace's
    `.claude/skills` run once, in the workspace. On a name clash the workspace skill wins, as in
    MulmoClaude's `discovery.ts`.
  - Each saved project's `.claude/skills` are separate tasks that run in that project.
  - A user-wide skill is never repeated once per project.
- **Claim marker.**
  - Workspace scope: in the workspace, where both apps see it.
  - Project scope: `hostStateRoot`, since MulmoClaude does not scan projects.
- **Missed windows**: never run, as for MulmoClaude's skills and `tasks.json` user tasks.
- **`agent:`** accepts `claude` (the default), `codex` and `antigravity`; any other value is not
  registered and is logged.
  - MulmoClaude does not claim a skill whose `agent:` it cannot run. Otherwise it would take the
    window and run it with Claude.
- **Plugin skills are not scheduled**, as in MulmoClaude.
- **`tasks.json` double runs**: out of scope here, tracked in #4022.

## Design

- **Claim.** It is an exclusive create (`open(path, "wx")`) of
  `<root>/config/scheduler/claims/<taskId>/<windowIso>`, so exactly one process wins a window even
  when both tick in the same millisecond.
  - It is not "is it due by `lastFetchedAt`". That read-then-write lets two hosts both decide to run.
  - Old claim files are pruned on registration.
- **Task ids.**
  - Workspace scope: `skill.<name>`, the same as MulmoClaude today, so its saved state and history
    carry over.
  - Project scope: `skill.<project-key>.<name>`, where the key is stable for a saved project path.
- **Reacting to changes.** The skill directories are watched, and so is the saved-project list; any
  change re-registers the skill tasks through one serialised refresh (MulmoClaude already serialises
  its refresh).
- **Route.** `GET /api/scheduler/tasks` lists skill tasks with `origin: "skill"`, plus the project
  path for project-scoped ones, so the #4014 screen can show which project a task belongs to.

## Tests (pure functions first)

- Parsing `schedule:` and `agent:`. Accepted: normal values. Rejected: an hour or minute out of
  range, a missing unit, zero, a negative, fractions where not allowed, an unknown agent, and a
  missing or malformed frontmatter.
- Scope resolution: which skills register where, and the name-clash precedence.
- Claim: the first create wins and the second loses; separate windows are independent; prune.
- Agent gating: the MulmoClaude side does not claim a skill naming an agent it cannot run.
