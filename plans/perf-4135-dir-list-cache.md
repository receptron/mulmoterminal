# perf: keep the Run / Skill lists per directory (#4135)

## Problem

Switching cells makes the header's Run and Skill buttons vanish and come back. `useDirList.load`
empties the list before every read, and both buttons render only when their list is non-empty, so
a directory read a moment ago is treated as never read. The read starts from the cell's own
directory; only a cell with none yet waits for the WebSocket session message (`serverCwd`) first.

Several readers of the same directory (Run menu, Skill menu, the palette, the launch form) each
send their own request, and `SkillMenu.vue` carries its own copy of the loader.

## Change

- `useDirList` takes an optional last-known store (`createLastKnown`, as `useGitStatus` uses).
  A `load(dir)` starts from that directory's remembered list instead of an empty one, and the
  fresh answer replaces it. `loading` still means "the fresh answer has not landed".
- `useDirScripts` and `useDirSkills` pass their stores. `SkillMenu.vue` uses `useDirSkills`
  instead of its own loader.
- **A remembered row is for showing only.** A script runs by its index in `script.json` as it is
  when the run arrives, so a row from before an edit would run whatever took its place. Until the
  fresh answer lands, the Run and Skill triggers are disabled, the palette offers no rows, and the
  launch form offers no script chips.
- Each reader sends its own request. Sharing one in-flight read between readers was tried and
  dropped: a read begun before an edit would answer a reader that started after it, which then
  enables an index the edit reassigned — a race main does not have.

## Invariants kept

- A list is remembered under the directory key it was read for, and only that key ever seeds it,
  so another directory's rows cannot appear under a new name (#1372).
- `forget()` still empties at once — the launch form calls it while the field is being typed in.
- A failed read clears the list AND the remembered entry, so a retry does not offer rows nothing
  confirmed.
- No directory (null) shows nothing and sends nothing.
- Only the newest request per view writes that view's value. The shared remembered entry takes a
  write only from a read that started after the one that last wrote it, so views whose reads land
  out of order cannot put an older answer (or an older failure) over a newer one. That order state
  is kept per directory only while a read of it is in flight. A read begun before
  `forgetLastKnown` writes nothing to the store.
- A superseded answer is dropped before its body is read.
- The resumable-session list is not remembered: its rows decide a resume.

## Out of scope

The server-side cost of `/api/skills` (#4136) and the synchronous tmux calls on WebSocket attach
(#4137).
