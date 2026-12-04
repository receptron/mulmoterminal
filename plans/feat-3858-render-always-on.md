# feat: the render tool group is always on for claude and codex project cells (#3858)

## Goal

A project (grid) cell running claude or codex gets the `render` GUI tool group without anyone ticking
**Canvas (render MCPs)** for its folder first. Today a folder that was never switched on gives the
agent no way to draw on the Canvas, and the switch only takes effect in cells opened after it.

## Decisions (owner, 2026-12-04)

- **Handed at spawn**, not registered: nothing is written to `~/.claude.json`. Same shape as a
  second-login cell (#2215), which is already handed its directory's groups as a generated
  `--mcp-config` under the per-group server ids.
- **No opt-out.** `render` is always on for these agents; the launcher shows its row as fixed on.
  So there is nothing to store.
- **claude and codex only.** Copilot, agy, grok, muse and cursor keep the per-folder switch.

## Why render and nothing else

`common/toolGroups.ts` orders the groups by damage. `render` writes only the artifact it drew, is
almost entirely in `AUTO_ALLOWED_TOOLS`, and is kept narrow so that agents approving a group as a
whole can be given it. `media` makes a paid Gemini call (`generateImage`) and stays a switch.

## Design

- `common/alwaysOnToolGroups.ts` (pure):
  - `ALWAYS_ON_TOOL_GROUPS = ["render"]`
  - `alwaysOnToolGroups(agent)` / `pickAlwaysOnToolGroups(pick, customAgents)`: the groups an agent
    (or an Agent Picker option, custom agents resolved to their kind) gets without a switch
  - `groupsHandedAtSpawn({ agent, registered, readsRegistrationItself })`: what a project cell is
    handed. An agent that reads the directory's registration itself (claude on the default login) is
    handed only the always-on groups it has NOT registered, so one server id is never configured
    twice. One that does not (codex, claude on a second login) is handed the union.
- Server:
  - `account-mcp.ts`: `accountDirectoryMcpGroups` becomes `claudeCellMcpGroups`, asked for every
    claude grid spawn rather than only account-bound ones.
  - `ws-routes.ts` codex handler: the registered groups go through `groupsHandedAtSpawn`.
  - Server ids stay `mulmoterminal-<group>`, so tool names and the grid's blind pre-approval
    (`GRID_MCP_TOOLS`) are unchanged.
- UI: `CellLaunchForm.vue` shows an always-on group's row as a checked, disabled box with
  "always on", for an agent that has it. Other agents still get the normal switch.

## Out of scope

- Making a switch reach a cell that is already running (register all groups, gate on the server,
  `notifications/tools/list_changed`). Discussed and deferred.
- Default-on for `media`, `data`, `external`, `plugins`; copilot and the file-reading agents.

## Verification

- Unit: `test/common/alwaysOnToolGroups.spec.ts`, updated `account-mcp.spec.ts`.
- Real: a claude grid cell in a folder with no registration reaches `presentChart`, verified on a
  scratch server (`verify-mulmoterminal`).
