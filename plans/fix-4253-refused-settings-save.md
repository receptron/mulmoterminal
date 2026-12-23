# A refused save puts the settings control back (#4253)

The browser flips a checkbox or a select before the handler runs. When the save is refused the stored
value has not changed, so Vue patches nothing and the control keeps showing what was never saved.

- Terminal keys, GitHub, Sessions: `saveSwitch` (`src/components/settings/saveSwitch.ts`) puts the box
  back when the saver answers false. The two selects do the same in place.
- Push on/off: the section only emits, and never hears how the save went. The box goes back at once
  and moves when the saved value comes down as a prop.
- Push kinds, sound kinds, sound per kind: the sections edit a mirror and send the whole of it, so a
  refused change also travelled with the next save. Their savers share `createWholeListSaver`
  (`src/composables/wholeListSaver.ts`): one request at a time, and the stored value is written once
  the last one has answered, as a new object, which resets the mirror. Writing it after each answer
  would undo an edit made while an earlier one was under way.

Not done: text fields, and the lists edited through a mirror (repositories, launchers, quick commands,
MCP servers, GitLab hosts). Other sections that already put themselves back keep their own code.
