# fix: a server started inside a psmux pane cannot open any cell (#4175)

## Symptom

On Windows with psmux, a MulmoTerminal started from inside a psmux pane opens every cell to

    psmux: sessions should be nested with care, unset PSMUX_SESSION to force
    [session ended]

## Cause

- A psmux pane sets `PSMUX_SESSION`, `TMUX` and `TMUX_PANE` on its children (psmux `src/pane.rs`
  `set_tmux_env`). The routing names (`PSMUX_TARGET_SESSION`, `PSMUX_SESSION_NAME`) and
  `PSMUX_ACTIVE` are not set there explicitly; they are dropped defensively.
- The cell's tmux client is spawned from our own environment, so it inherits them.
- psmux refuses an attaching `new-session` when `PSMUX_SESSION` is non-empty or `PSMUX_ACTIVE=1`
  (`src/util.rs` `inside_psmux_pane`), whatever server `-L` names, before the `-A` existing-session
  branch, so a reattach is refused too. Real tmux decides nesting differently (it matches the
  client's tty against its own panes), and macOS and Linux have not shown this.

## Fix

- `PSMUX_PANE_ENV_NAMES` in `server/infra/process/psmux.ts`: the pane variables.
- `tmuxClientDroppedNames(psmux)` returns them on psmux, and `spawnPty` removes them from the
  client's FINAL environment — after the directory's reserved values are merged, since a
  reservation would otherwise bring one back — matched without case (`withoutNamesIgnoringCase`),
  since Windows env names are case-insensitive.
- The pane's own `-e` environment is untouched, and psmux sets its own values on the panes it creates.
- A real tmux client keeps `TMUX`, as before.
- Not dropped: `PSMUX_REMOTE_ATTACH` / `PSMUX_SWITCH_TO`, internal flags a pane is not given.

## Out of scope

- The server's other tmux commands (`has-session`, `capture-pane`, …) still run with our full
  environment. They are detached commands that psmux's nesting guard does not stop; whether a
  leaked `PSMUX_TARGET_SESSION` can misroute one is unverified, because there is no Windows machine
  here.

## Verification

- Specs: the pure list (`tmux.spec.ts`) and the spawn wiring (`pty-spawn-env.spec.ts`); the wiring
  spec fails with the flag forced to `false`.
- Windows with psmux: to be confirmed by the reporter after release.
