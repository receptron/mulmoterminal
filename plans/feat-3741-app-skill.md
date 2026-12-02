# #3741 part 2: a bundled skill for calling an app by name

Part 1 (#3742) added `mulmoterminal app <tool> '<json>'`, which calls an app for any cell. An agent
does not know the command exists, and does not know the arguments of an app it was not handed as a
tool. This part gives it both.

## What ships

- `server/skills/mulmoterminal-app/SKILL.md`, listed in `BUNDLED_SKILL_NAMES`. It tells the agent:
  - use it only when the user names an app, never to pick one on its own;
  - call the tool directly when the agent already has it;
  - `list`, then `describe`, then the call with the JSON on standard input;
  - what each refusal means, and to stop rather than work around one.
- `mulmoterminal app describe <tool>` and `GET /api/apps/:toolName`, which answer
  `{ name, description, group, parameters }`. `/api/tools` carries no schema, and an agent that
  guesses arguments fails the call.

## Decisions

- **describe refuses what a call refuses.** One lookup (`offeredApp`) answers both routes: 404 for
  an unknown name, 403 for a tool in no group or one in `NEVER_AUTO_APPROVED_TOOLS`. Describing a
  tool the command will not call would only invite the call.
- **describe takes no session.** The schema is the same for every cell. A cell's restriction is
  still enforced by the call.
- **The skill is not routed from `mulmoterminal-config`.** It writes no setting, like the other
  non-settings skills listed in the router spec.
- **`npx -y mulmoterminal@latest app` is the fallback** when `mulmoterminal` is not on the PATH. It
  is the same fallback `mulmoterminal-plugin-create` uses.

## Not in this part

Part 3: an Apps list in the UI (the Canvas and the command palette), and opening the cell's Canvas
on an explicit call.
