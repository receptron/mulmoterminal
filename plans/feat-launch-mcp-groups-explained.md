# Launch form: explain the GUI tool switches (#4010)

## Goal

A user looking at the launch form's per-folder tool switches can tell what each one lets the agent
do, when to turn it on, and what it costs — without hovering and without knowing the group ids.
Wording and layout only: what each switch registers is unchanged.

## Changes

- `launch.mcpGroups.<group>.{title,hint}` in every locale replaces `TOOL_GROUP_HEADINGS`
  (English-only, used by the launch form alone). The English module `satisfies Record<ToolGroup, …>`
  and the other locales follow it through `Messages`, so a group without a title and hint is a type
  error, which is the completeness the `Record` gave.
- A section heading (`launch.mcpGroupsTitle`). No note on the order: render is first but carries
  presentBrep, so "least reach at the top" would not hold.
- Row: title, then the hint on its own line. The group id leaves the visible label; the hover
  (`tips.launch.mcpGroup`) still names the server id and tools.
- An always-on group (render for claude / codex, #3858): the row is marked `launch.mcpGroupAlwaysOn`,
  and a sub-row `launch.mcpGroupBrep` + `launch.mcpGroupBrepHint` labels the same
  `cell-mcp-toggle-render` switch as what ticking it still adds. On other agents the plain render
  switch carries `launch.mcpGroupBrepIncluded`, since it turns presentBrep on too.
- Each checkbox's `aria-describedby` points at its row's visible text; its `aria-label` (the
  server id) would otherwise hide that text from a screen reader.
- The workspace's "All of them, automatically" line moves to `launch.mcpGroupsAll`, listing the
  translated titles.

## Not changed

Group membership, ordering, the registration call, the hover text, the next-start note.
