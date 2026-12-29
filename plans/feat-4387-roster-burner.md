# feat: how hard each session is working, in the roster (#4387)

First part of #4387: items 1 to 3. The dot of a working roster row becomes a burner.

## Decisions

- **Scope**: items 1–3 here. Item 4 (idle rows on one line) follows in its own PR, as a setting that is off by default.
  Items 5–7 (stove, "gone quiet", folded roster and cell headers) are later.
- **Only a strong flame moves.** The roster spends motion on "needs input" (`rosterAlertClasses.ts`); a flame that is
  simmering or cooking holds still. Reduced motion stops the strong one too.
- **Levels** (`src/components/burner.ts`), only while the row reads as working:
  burn = 5 or more active agents, or CPU heat level 3 or more; simmer = background work alone; cook = the rest.
  Burn is decided first, so many background agents do not read as simmering.
- **Active agents** are the distinct agents, the main one included, that sent a prompt or tool hook in the last minute
  (`server/session/activity/active-agents.ts`). Subagent hooks carry `agent_id` already; nothing new is registered.
  An agent that thinks, or runs one tool, for longer than that is not counted until its next one.
  A turn that ends, or fails, with no background work clears the count at once, so the next turn does not inherit it.
- **Its own frame** (`agents`), not a field of `heat`: the heat needs tmux and `ps`, the count needs neither.
- **CPU is measured whatever `playfulEffects` says.** "off" now hides the pictures only, in the browser.

## Not covered

- #4386: a server left running keeps its row simmering until that is fixed.
- Agents that report no subagents are judged by CPU and their status alone.
