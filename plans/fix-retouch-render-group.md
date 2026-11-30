# fix: retouchPhoto in the render group, auto-allowed (#3663)

## Problem

`retouchPhoto` was put in `media`, so a project cell only had it where its directory turned `media`
on, and a cell asked to retouch a photo could not find it. `media` is "generation that is slow,
costly, and lands files on disk"; `retouchPhoto` draws a photo on the Canvas and writes nothing.

## Change

| File | Change |
|---|---|
| `common/toolGroups.ts` | `retouchPhoto` → `render`, and onto `AUTO_ALLOWED_TOOLS` with the reason beside the list |
| `plugins/retouchPhoto/toolDefinition.ts` | the prompt no longer repeats the filter names the schema's enum already lists |
| `test/common/toolGroups.spec.ts` | the group and the pinned auto-allow list |

## Decisions

- **render, by the group's own definition**: it draws for the user and writes nothing but its own
  artifact — here not even that, since the JPEG save is a download the user starts.
- **Auto-allowed**: no process, no network, no cost, nothing written. It reads the image at the path
  through the one-file grant, but its result carries only the path and the values, so nothing of the
  file reaches the agent; only image types are accepted. The workspace already ran it unprompted
  (it was never in `NEVER_AUTO_APPROVED_TOOLS`); a grid cell now agrees.
- **What it costs a cell**: the tool's definition is sent with the tool list on every turn of every
  cell that has `render`. The prompt trim is the part of that this change can shrink without touching
  `adjustments.ts`, which #3662 is editing.
