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
  - As built, both scopes claim under `hostStateRoot(workspace)`: that IS the workspace when it is
    the one MulmoClaude manages (so the two hosts share markers there), and otherwise a private
    directory, so nothing is ever written into a user's project.
- **Missed windows**: never run, as for MulmoClaude's skills and `tasks.json` user tasks.
- **`agent:`** accepts `claude` (the default), `codex` and `antigravity`; any other value is not
  registered and is logged.
  - **As built, this PR runs `claude` only**; a codex or antigravity skill is logged as not
    runnable and left unclaimed. A scheduled run records its result when the agent's turn ends,
    and neither agent reports that reliably yet: codex's turn boundary does not call the completion
    hook, and antigravity's Stop hook depends on a hooks file we cannot always write. Each needs
    its own change first.
  - MulmoClaude does not claim a skill whose `agent:` it cannot run. Otherwise it would take the
    window and run it with Claude.
- **Plugin skills are not scheduled**, as in MulmoClaude.
- **`tasks.json` double runs**: out of scope here, tracked in #4022.

## Design

- **Claim.** It is an exclusive create (`open(path, "wx")`) of
  `<root>/config/scheduler/claims/<digest of taskId>/<window epoch ms>`, so exactly one process wins
  a window even when both tick in the same millisecond. It lives in `@mulmoclaude/core`
  (receptron/mulmoclaude#3832), so both hosts compute the same path.
  - It is not "is it due by `lastFetchedAt`". That read-then-write lets two hosts both decide to run.
  - Old claim files are pruned when a window is claimed, at most once a day per task.
- **Task ids.**
  - Workspace scope: `skill.<name>`, the same as MulmoClaude today, so its saved state and history
    carry over.
  - Project scope: `skill.<project-key>.<name>`, where the key is taken from the project's REAL
    path, so a project saved under a link and under its target keeps one history.
- **Reacting to changes.** As built, the skill directories and the saved-project list are read
  again on a poll (`SKILL_SYNC_INTERVAL_MS`) rather than watched: a project's skills dir may not
  exist yet, and a watcher per project multiplies with the list. A read that finds what
  the last one found asks for no refresh; one that fails keeps the current registrations.
- **Reading the skills.** The scheduler has its own reader (`skill-scan.ts`) rather than the Skill
  menu's. The menu drops what it cannot read, which costs it nothing; for the scheduler, reading an
  error as "no skill" would unregister one. So only absence (a missing directory, entry or
  SKILL.md) is absence, and any other failure keeps that scope's last good read. A SKILL.md is read
  through one open handle, only when it is a regular file, up to the SKILL.md size cap, without
  blocking on a FIFO.
  - What counts as a skill, and which one owns a name, follows MulmoClaude's discovery: a SKILL.md
    with a frontmatter header and a description, parsed by the same YAML parser. The menu's line
    scanner reads a quoted key or a block scalar differently, which would let a user skill run
    that the workspace's own skill of that name shadows in MulmoClaude.
  - Differences from MulmoClaude, on purpose: the slug must also be one `/<slug>` can carry
    (`SLUG_RE`), since it is typed into a chat with nobody watching; a skill switched `"off"` in
    claude's settings is not scheduled, since claude refuses it when typed (MulmoClaude does not
    read that switch), and a settings file that cannot be read keeps the current registrations; `roleId:` is
    used by MulmoClaude only (core reads it for both), as there are no roles here.
  - A saved project is scanned only when the launcher would open it (absolute, existing directory,
    `~` expanded), so a relative or deleted preset is neither scanned nor run. A project's skills
    run in its real path, so a link retargeted later cannot move a run elsewhere.
- **Saved state before the first run.** A run saves the whole state map, so no skill registers
  until the scheduler's saved state has loaded. A boot with nothing else to schedule never loads it,
  so the skills ask for that load, and wait for it to succeed; until it does, nothing is registered
  and the next poll asks again.
- **Intervals under a minute.** Core accepts down to `10s`, but the tick is once a minute and a tick
  runs the latest window only, so such an interval runs once a minute per host (two hosts may claim
  different windows). The guide says so, and the Automations row shows the interval as it runs.
- **A scope that cannot be read keeps what it last read.** Each scope (the workspace, each project) is
  read on its own; one that fails keeps the skills of its last good read, so it neither drops its
  tasks nor holds back the others. A project no longer saved is dropped. Only the project list itself failing keeps
  everything.
- **An oversized SKILL.md is still a skill**, read up to the size cap, so it shadows a user skill of
  the same name as in MulmoClaude. A header closed within the cap (the fence with its line ending) is
  read as the whole file would be; one still open at the cap keeps its name without being scheduled. An oversized settings file throws.
- **A load that fails after skills registered suspends them at once and then unregisters them**
  until a load succeeds, so nothing runs on a state that did not load: each skill's run checks the
  state at the tick, and the failure triggers a pass that unregisters them. Every pass with something
  to schedule asks for the state again, changed skills or not.
- **Route.** `GET /api/scheduler/tasks` lists skill tasks with `origin: "skill"`, plus the project
  path for project-scoped ones, so the #4014 screen can show which project a task belongs to. A
  sub-minute interval is reported as it runs (once a minute); MulmoClaude reports the configured one.

## Tests (pure functions first)

- Parsing `schedule:` and `agent:`. Accepted: normal values. Rejected: an hour or minute out of
  range, a missing unit, zero, a negative, fractions where not allowed, an unknown agent, and a
  missing or malformed frontmatter.
- Scope resolution: which skills register where, and the name-clash precedence.
- Claim: the first create wins and the second loses; separate windows are independent; prune.
- Agent gating: the MulmoClaude side does not claim a skill naming an agent it cannot run.
