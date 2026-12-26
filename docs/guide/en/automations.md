---
title: Run things at set times — scheduled skills and tasks
nav_title: Run things at set times
layout: default
parent: Extensions
grand_parent: English
nav_order: 10
description: Let an agent do the morning summary or a regular check by itself. One line in a skill sets the time, and one screen shows when it ran, whether it worked and when it runs next. How to start, how to write the time, how to check, and what to do when it does not run.
---

# Run things at set times
{: .no_toc }

"Every morning, sum up yesterday's changes." "A few times a week, look for broken links." An agent can do work like this at set times.

- **Add one line, `schedule:`, to a skill.** A skill is a file with instructions for an agent.
- When the time comes, a new chat starts and follows them. It works in the background and no cell appears, so have it write its result to a file.
- The **Automations** screen shows when each ran, whether it worked, and when it runs next.

It runs **only while MulmoTerminal is running**. A skill or task missed in between is not made up.

1. TOC
{:toc}

## Make the first one {#first}

As an example, a skill that sums up yesterday's changes every day at 09:00 UTC.

**1. Write the instructions.** Save them as `.claude/skills/morning-summary/SKILL.md` in the [workspace](glossary.html#workspace)
(the folder you started MulmoTerminal in, unless you named another).

```markdown
---
description: Sum up yesterday's changes
schedule: daily 09:00
---

Read what was committed in ~/projects/shop yesterday.
Sum it up in at most 5 lines that anybody can understand,
and write that to reports/morning.md in this folder.
When nothing changed, write "No changes".
```

The time is in **UTC**, so work out yours first: 09:00 in New York is `14:00` in winter and `13:00` in summer. You can also ask an agent to write
it: "Make a skill that sums up yesterday's changes every morning at nine."

**2. Run it once by hand.** Type `/morning-summary` in a Claude cell of the workspace. See that it gets to the end without asking for
permission or anything else. When it runs by itself, nobody is there to answer.
When it asks for a permission, allow it for good and not only once, or change the instructions so that it is not needed, and run it again.

**3. See that it is registered.** Wait about a minute, then open **More features → Automations** in the toolbar. When `morning-summary` is listed
with its **Next** time, in your own time zone, it is done. No restart is needed.

## Writing the time {#schedule}

| What you write | When it runs |
|---|---|
| `schedule: daily 00:00` | Every day at 00:00 UTC |
| `schedule: daily 09:30` | Every day at 09:30 UTC |
| `schedule: interval 30m` | Every 30 minutes |
| `schedule: interval 6h` | Every 6 hours |

Write the hour with two digits: `09:30`, not `9:30`. An interval is in seconds (`s`), minutes (`m`) or hours (`h`). The time is checked once a minute, so nothing runs more often than that.
There is no "weekdays only" or "first of the month": let it run every day, and write "on a weekend, stop without doing anything" in the instructions.

`description:` is needed too. The name of the skill's folder starts with a letter or digit and has only letters, digits, `-` and `_`.

## Where to put it, and where it runs {#where}

| Where the skill is | Where it runs |
|---|---|
| `.claude/skills/` of the workspace | The workspace |
| `~/.claude/skills/` (your own skills) | The workspace |
| `.claude/skills/` of a saved project | That project |

For work on a project's files, putting it in that project is the simplest.

## Which agent runs it {#agent}

Claude, when you write nothing. `agent: codex` or `agent: antigravity` changes that.

- **Codex** never stops to ask for permission. What it is not allowed to do fails on the spot.
- **Antigravity** approves its own actions, so schedule only skills whose instructions you trust. Open Antigravity in that folder once beforehand and
  trust the folder. It does not run on Windows.

In every case, **each run uses up some of that agent's usage.** Mind this with short intervals.

## Reading the screen {#screen}

![The Automations screen: tasks, skills, calendars and refreshes, each with its name, its schedule in local time, its last run and its next](../images/v16.0.0-automations-en.png)

- What is failing comes first.
- Press a row for its details and today's runs.
- Beside your own, some are built in: the refresh of collections and feeds, the Google Calendar sync, the refresh of Insights and, once
  switched on, the development worklog.

The screen only shows. Change things here:

| To change | Go to |
|---|---|
| A skill's time or instructions | Its `SKILL.md`. It takes effect in about a minute |
| Stop a skill | Delete its `schedule:` line |
| The built-in ones | **Settings → Sessions and background tasks** |
| A task in `tasks.json` | That file. After stopping one or changing its time, restart MulmoTerminal |

## Without making a skill {#tasks}

When the instructions fit into a sentence, `config/scheduler/tasks.json` in the workspace will do.

```json
[
  {
    "id": "link-check",
    "name": "Broken links",
    "prompt": "Look for broken links in the docs folder and write them to reports/links.md.",
    "schedule": { "type": "daily", "time": "09:00" }
  }
]
```

The time is in UTC. For an interval, write `{ "type": "interval", "intervalMs": 3600000 }` (milliseconds; this is one hour).
`"enabled": false` stops a task. Restart MulmoTerminal after changing the file.

## Together with MulmoClaude {#mulmoclaude}

When both use the same workspace, they share the skills and the tasks. With both running, each run happens **once, in one of the two**.

## When it does not run {#troubleshooting}

| What you see | What to check |
|---|---|
| It is not on the Automations screen | Is there a `description:`? Is `schedule:` written as above, with a two-digit hour (`09:00`)? Are there spaces or other characters in the folder's name? For a project's skill, is that folder saved? |
| The time is off by some hours | `schedule:` is in UTC. The screen shows your own time zone |
| It did not run last time | MulmoTerminal was not running then, or the computer was asleep. It is not made up. Or it did start and is waiting for a permission or an answer (it shows as failed only up to a day later). Run it once by hand to see |
| It failed | The error is on the row. Run it once by hand and see whether it stops on the way |
| "Will not run" | In `tasks.json`, the `prompt` is empty or the `schedule` is not written right |

## More {#more}

- [Scheduled skills in detail](features.html) (the row "Scheduled skills")
- [Does a skill help? Measure it](skill-eval.html)
- [Configuration](config.html)
