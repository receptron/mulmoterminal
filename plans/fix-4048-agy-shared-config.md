# fix #4048: a spawn must not damage a directory's shared MCP / skills config

## Problem

Every agy, cursor and grok spawn rewrites a per-directory config file that other sessions and the
user also rely on (`.agents/mcp_config.json`, `.cursor/mcp.json`, `.grok/config.toml`), using the
tool groups the directory registered with Claude Code. Three paths could damage that file:

1. `registeredGuiMcpGroups` read every failure (unreadable, half-written, not a regular file) as
   "nothing registered", and every caller also turned a rejection into `[]`. The spawn then removed
   our entries for the groups it missed, and could delete the file.
2. `readMcpServers` kept only `mcpServers` and read a non-object `mcpServers` as `{}`. The agy and
   cursor writers then rebuilt the file as `{ mcpServers }` or deleted it, losing every other
   top-level field.
3. The agy `skills.json` / `hooks.json` reader and the MCP config readers used `readFileSync`, so a
   FIFO at the path blocked the event loop.

## Change

- `registeredGuiMcpGroups` is strict: a missing file (or a missing directory on the way) is
  empty; any other read failure, a parse failure, or a JSON root that is not an object rejects.
- The groups handed to a directory-config spawn are `readonly ToolGroup[] | null`. `null` means
  the lookup failed, and the shared file is then left exactly as it is. Everything else that used
  the groups (entitlement, a per-session MCP config) reads `null` as no groups, which is what it
  did before.
  - Sites: the agy/grok/muse cell route, the cursor cell route, background chats, issue sessions,
    the GUI-group switch route, and the scheduled agy run (whose lookup now rejects the run rather
    than spawning on a guess).
- `readMcpServers` returns the parsed root as well as the map. A non-object `mcpServers` refuses
  the write. The writers keep every other top-level field, and delete the file only when nothing
  but our entries was in it.
- A sync reader `readRegularFileTextSync` opens nonblocking and checks the open descriptor is a
  regular file. The agy config reader, `readMcpServers` and grok's reader use it: absent is empty,
  anything else that is not a readable regular file means "do not write".

## Not changed

- The GET `/api/gui-mcp-groups` display still shows a failed lookup as no groups (switches OFF).
- Symlinks: already refused before any read by `symlinkFreeWriteTarget`.

## Tests

- lookup: absent is empty; unreadable, half-written, non-object root and a FIFO reject.
- `readMcpServers` / writers: other top-level fields survive a write and a removal of our last
  entry; a non-object `mcpServers` is not rewritten; a FIFO is not read and not rewritten.
- spawn: a `null` group lookup leaves the agy, grok and cursor files untouched.
