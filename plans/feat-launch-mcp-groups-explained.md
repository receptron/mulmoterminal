# Launch form: explain the GUI tool switches (#4010)

## Goal

A user looking at the launch form's per-folder tool switches can tell what each one lets the agent
do, when to turn it on, and what it costs — without hovering and without knowing the group ids.
Wording and layout only: what each switch registers is unchanged.

## Changes

- `launch.mcpGroups.<group>.{title,hint}` in every locale replaces `TOOL_GROUP_HEADINGS`
  (English-only, used by the launch form alone). A spec pins every group in `TOOL_GROUPS` to a
  non-empty title and hint in every locale, which is the completeness the `Record` gave.
- A section heading (`launch.mcpGroupsTitle`) and an order note (`launch.mcpGroupsOrder`).
- Row: title, then the hint on its own line. The group id leaves the visible label; the hover
  (`tips.launch.mcpGroup`) still names the server id and tools.
- An always-on group (render for claude / codex, #3858): the row shows `launch.mcpGroupAlwaysOn`
  and no box; a sub-row `launch.mcpGroupBrep` + `launch.mcpGroupBrepHint` carries the same
  `cell-mcp-toggle-render` switch. Other agents keep the plain switch.
- The workspace's "All of them, automatically" line moves to `launch.mcpGroupsAll`, listing the
  translated titles.

## Not changed

Group membership, ordering, the registration call, the hover text, the next-start note.
