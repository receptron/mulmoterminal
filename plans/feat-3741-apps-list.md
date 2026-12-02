# #3741 part 3: the Canvas's Apps list

Parts 1 and 2 let an agent call an app the user names. This part lets the user open one without the
agent: an **Apps** button in the Canvas header lists the apps, builds a form from the chosen app's
argument schema, and calls `POST /api/apps/call` for that cell.

## What ships

- `src/components/AppLauncher.vue`, opened from `canvas-apps-btn` in `GuiPanel.vue`.
- `src/utils/appEntries.ts`: the apps an `/api/tools` answer offers, in TOOL_GROUPS order, filtered by
  the same rule the server refuses with.
- `src/utils/appForm.ts`: a JSON Schema's properties as fields (text, path, number, integer, boolean,
  choice, JSON) and the typed values back as arguments.
- `common/appCallRefusal.ts`: the refusal rule moved out of `server/routes/` so the page and the
  server decide from one function.
- i18n in all five languages.

## Decisions

- **The rule is shared.** The page lists only what a call would accept, from the server's own
  predicate, so the list cannot offer a button that only ever fails.
- **A string named `...path` gets the native file dialog** (`pickPaths`): it returns an absolute
  path, which is what retouchPhoto and the video tools take.
- **Anything the form has no control for is typed as JSON.** A required object none of whose own
  properties is required (retouchPhoto's `adjustments`) is sent as `{}` when left empty: without
  that the most obvious app asked for JSON it does not need. Found by driving the real page.
- **The list is the session's, decided by the server.** `GET /api/apps?sessionId=` answers every
  grouped app a call accepts, cut to the session's restriction (#3033). Not `/api/tools?sessionId=`:
  that narrows to the groups the cell's folder registered, which would hide exactly the apps this
  feature exists to reach.
- **A late answer is dropped.** A generation token covers the list, each choice and a cell change.
- **Not on a remote cell.** `/api/apps/call` is this server's route and is never forwarded.
- **The Canvas already opens on an explicit call.** Driven on a scratch server: a call for a grid
  cell with no Canvas open enlarges it and opens its Canvas, through the same session channel an
  agent's card uses. No change was needed for that half of the issue.

## Not in this part

The command palette entry (an "Open app" row that opens this list for the current cell).
