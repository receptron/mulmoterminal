# fix #4048: a spawn must not damage a directory's shared MCP / skills config

## Problem

Every agy, cursor and grok spawn rewrites a per-directory config file that other sessions and the
user also rely on (`.agents/mcp_config.json`, `.cursor/mcp.json`, `.grok/config.toml`), using the
tool groups the directory registered with Claude Code. Three paths could damage that file:

1. `registeredGuiMcpGroups` read every failure (unreadable, half-written, not a regular file) as
   "nothing registered", and every caller also turned a rejection into `[]`. The spawn then removed
   our entries for the groups it missed, and could delete the file.
2. The old MCP reader kept only `mcpServers` and read a non-object `mcpServers` as `{}`. The agy and
   cursor writers then rebuilt the file as `{ mcpServers }` or deleted it, losing every other
   top-level field.
3. The agy `skills.json` / `hooks.json` reader and the MCP config readers used `readFileSync`, so a
   FIFO at the path blocked the event loop.

## Change

- `registeredGuiMcpGroups` is strict: a missing file (or a missing directory on the way) is
  empty; any other read failure, a parse failure, a JSON root that is not an object, or a
  `mcpServers` / `projects` / matching project entry that is present but not an object rejects.
  "Missing" is one shape only: no entry at the file or any missing directory above it, up to one
  that resolves to a directory; a dangling link or a file in the way rejects (Windows reports the
  latter as ENOENT). A volume unmounted from a plain mount-point directory still reads as missing.
  The error names the file (the resolved Claude config path included), never its text. A file that is
  not valid UTF-8 is refused by every reader here, since decoding would replace the bad bytes. The whole lookup fails when one file does. The
  directory's resolved spelling is a key too, so a `realpath` failure other than "gone" also fails it.
- The GET route answers a failed lookup with 503, not `[]`: the launcher reads its answer to decide
  what a worktree launch writes, and `[]` would make it REMOVE registrations. A non-OK answer is
  already treated as unknown: for the source folder it hides the switches and mirrors nothing; for
  a worktree target it writes every position the source is known to have.
- The GET route also answers 404, not `[]`, for a directory it cannot inspect.
- The agy and cursor MCP files and agy's skills/hooks files are not rewritten when a number in them
  would be written back differently (each number's source text is compared, as an exact decimal,
  with what `JSON.stringify` writes for its parsed value). A reader that only looks (the scheduled
  run's hooks check) parses plainly, so such a file does not stop a run whose hook is in place.
- The groups handed to a directory-config spawn are `readonly ToolGroup[] | null`. `null` means
  the lookup failed, and the shared file is then left exactly as it is, so an agy or grok session
  gets the groups the file last carried, like every other session there. Muse and cursor record
  their groups per session, and read `null` as none.
  - Sites: the agy/grok/muse cell route, the cursor cell route, background chats, issue sessions,
    the GUI-group switch route, and the scheduled agy run (whose lookup now rejects the run rather
    than spawning on a guess).
- `readMcpConfigFile` returns the parsed root as well as the map. A non-object `mcpServers` refuses
  the write. The writers keep every other top-level field, and delete the file only when nothing
  but our entries was in it.
- A sync reader `readRegularFileTextSync` opens nonblocking and checks the open descriptor is a
  regular file. The agy config reader, `readMcpConfigFile` and grok's reader use it: absent is empty,
  anything else that is not a readable regular file means "do not write".

## Not changed

- Symlinks: the agy, cursor and (now) grok syncs refuse a symlinked target with
  `symlinkFreeWriteTarget` before reading; the regular-file reader itself follows links.
- The MCP writers still write in place rather than atomically (pre-existing).
- A reconnect can look the groups up against the session's remembered directory while spawning in
  the request's (pre-existing; #4063).

## Tests

- lookup: absent is empty; unreadable, half-written, non-object root and a FIFO reject.
- `readMcpConfigFile` / writers: other top-level fields survive a write and a removal of our last
  entry; a non-object `mcpServers` is not rewritten; a FIFO is not read and not rewritten.
- spawn: a `null` group lookup leaves the agy, grok and cursor files untouched.
