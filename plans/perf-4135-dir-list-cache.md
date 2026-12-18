# perf: keep the Run / Skill lists per directory (#4135)

## Problem

Switching cells makes the header's Run and Skill buttons vanish and come back. `useDirList.load`
empties the list before every read, and both buttons render only when their list is non-empty, so
a directory read a moment ago is treated as never read. The read itself waits on the WebSocket
session message (`serverCwd`), so the gap is the connection plus the read.

Several readers of the same directory (Run menu, Skill menu, the palette, the launch form) each
send their own request, and `SkillMenu.vue` carries its own copy of the loader.

## Change

- `useDirList` takes an optional last-known store (`createLastKnown`, as `useGitStatus` uses).
  A `load(dir)` starts from that directory's remembered list instead of an empty one, and the
  fresh answer replaces it. `loading` still means "the fresh answer has not landed".
- Reads of the same URL that overlap share one request, for the remembered lists only. The
  resumable-session list is not shared: its occupancy fields decide a resume, so a caller must
  not join a read that started before the state it is acting on.
- `useDirScripts` and `useDirSkills` pass their stores. `SkillMenu.vue` uses `useDirSkills`
  instead of its own loader.

## Invariants kept

- A list is remembered under the directory key it was read for, and only that key ever seeds it,
  so another directory's rows cannot appear under a new name (#1372).
- `forget()` still empties at once — the launch form calls it while the field is being typed in.
- A failed read still clears the list rather than leaving rows that may be wrong.
- No directory (null) shows nothing and sends nothing.
- Only the newest request per view writes the value and the store (`setterFor` per request).

## Out of scope

The server-side cost of `/api/skills` (#4136) and the synchronous tmux calls on WebSocket attach
(#4137).
