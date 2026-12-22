# feat: a bottleneck report from a repository's Insights (#4204)

## Goal

Answer what a repository waits for, whose turn it is and where its bugs gather, and turn the answer
into issues whose effect can be checked. For anyone's GitHub repository, with nothing set up in it.

## Shape

```
Insights ─ button ─► repoReportChat.ts ─► agent on mulmoterminal-repo-report
                                             ├─ collect.mjs        the command: prints JSON
                                             │   ├─ arguments.mjs      pure: what was asked for
                                             │   ├─ github.mjs         PRs through `gh`
                                             │   ├─ report.mjs         one run, with the readers passed in
                                             │   ├─ history.mjs        pure: a PR as it stood at an instant
                                             │   ├─ turns.mjs          pure: whose turn, at every instant
                                             │   ├─ figures.mjs        pure: the figures
                                             │   ├─ coupling.mjs       pure: files that change together
                                             │   └─ conversations.mjs  optional: local Claude Code logs
                                             └─ diagnose → report → issues the user picks → compare later
```

## Decisions

- **A skill, not more charts.** The figures need explaining against the PRs behind them, which is an
  agent's work. The program computes and the agent never does.
- **Plain Node in the skill's folder**, no dependency and no server route: the figures are the same for
  any agent, and the insights store keeps its shape.
- **GitHub alone is enough.** Conversations only refine a turn GitHub sees as one.
- **One turn at a time**, so the hours add up to the time open. Order: draft, CI running on the newest
  commit, a failed check, then the last human move. Bots never move it;
  those GitHub calls users are named with `--bot`, after the agent has looked at them.
- **A past period knows nothing later.** Merges, checks and events after its end are masked before anything
  is computed. Titles, labels, linked issues, sizes and files are the exception: GitHub gives them as they
  are today.
- **A failed check that is merged over does not hold a PR**: one that failed on that PR's own merged
  head, or on a good share of merged heads.
- **Every comparison carries its control**: a file's fix share is read at the low end of its interval
  against the repository's share; fixes after a feature beside fixes before it.
- **Whose turn, not who is slow.** The skill forbids ranking people.
- **Privacy.** Logins' hours and anything from conversations stay out of issues.

## Not here

The insights store and dashboard, GitLab, and other agents' conversations.
