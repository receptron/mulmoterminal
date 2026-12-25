# Make the folder when a session is started in one that does not exist (#4354)

## Now

The launch form checks the Working directory (`/api/dir-suggest`) and refuses one that is not there, so a new project
needs its folder made first, somewhere else.

## Change

- `missingDir` in `config.json`: `ask` (default), `create`, `create-git`, `refuse`. `refuse` is what the form did before.
- With `ask`, a start in a missing folder opens three buttons under the field: make it, make it and run `git init`, or
  cancel. A checkbox saves the answer as the setting. Settings → Sessions and background tasks changes it back.
- `POST /api/create-dir` makes the folder, parents included, and runs `git init` only in one it made itself.
- The launch commands of the form go through the same check, as they start in the same folder.

## Decisions

- The setting is saved only once the folder was made, so an answer that failed is not repeated by itself. "Cancel" is
  saved at once.
- When only `git init` fails, the folder stays and nothing starts: the reason is shown, and the next start opens it.
- What waited may not take the screen from where the user went meanwhile, so a launch command hands over the screen it was
  asked on, as the other starts do.

## Not changed

- The remote launch form: it does not check whether a folder exists on its host.
- The start button of a recent-directory chip: a chip of a deleted project would bring back an empty folder on one click.
