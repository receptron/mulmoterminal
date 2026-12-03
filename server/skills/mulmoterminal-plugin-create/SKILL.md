---
name: mulmoterminal-plugin-create
description: Build a MulmoTerminal plugin (a gui-chat-protocol tool with its own card) with the user, by asking one question at a time until the idea is concrete, then scaffolding it from the npm template, building it, installing it into this workspace and trying it in place — and again after every change. Use when the user wants to make, build or prototype a plugin, a new tool, or a custom card for MulmoTerminal or MulmoClaude, or presses "Make a plugin" in Settings → Installed plugins — and later, to hand the plugin they made to other people (share, publish or release it on GitHub or npm). Works in whatever language the user writes in.
---

# Make a plugin with the user

A plugin is one tool an agent can call (`TOOL_DEFINITION` + a handler that runs in the MulmoTerminal
server) and, optionally, a card that draws the result (`View.vue`). The template
`create-mulmoclaude-plugin` is a working counter; you turn it into what the user wants.

The user may not be an engineer. Ask about what the tool is FOR, not about code, until step 2.
When the request says `reply in <language>`, use that language from your first message on.

## 1. Ask, one question at a time

Ask ONE question per message and wait for the answer. When an answer is vague, ask a follow-up
instead of guessing. Skip a question the user already answered. Cover:

1. **When should an agent call it?** One sentence. It becomes the tool's `description`.
2. **What does it need to be told?** Each input, its type, whether it is required. It becomes the
   JSON Schema in `definition.ts`.
3. **What does it answer, and what should the card show?** The handler returns `{ message, data }`:
   `message` is what the agent reads, `data` is what the card draws. No card is fine: then there is
   no `data`.
4. **Does it keep anything?** Data that must survive goes in `files.data` (the template's counter
   does). Should the card have buttons that act on it (`dispatch`)?
5. **Does it call an outside service?** Which one, and does that need a key? Plugins use the
   runtime's `fetch`, never their own; a key must not be written into the code.
6. **Names.** The npm package name (e.g. `@<their-npm-user>/weather-card`, or unscoped) and the tool
   name (camelCase, a verb: `fetchWeather`). The card's languages (en / ja).

Then check the tool name is free. A name already offered here is not offered again (only the server log says why):

```bash
curl --noproxy localhost -s "http://localhost:${MULMOTERMINAL_PORT:-34567}/api/tools" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).tools.map(t=>t.toolName).join("\n")))'
```

If it is taken, say by what, and ask for another name.

Finally show the whole spec on one screen (purpose, inputs, answer, card, storage, outside services,
names, folder) and **wait for the user's approval** before writing anything.

## 2. Scaffold

In the cell's current directory, unless the user named another:

```bash
npx create-mulmoclaude-plugin@latest <npm name>
cd <the folder it created>
yarn install
```

The folder is named after the package (a scope is dropped). Read its `README.md`: it explains the
files and the runtime API. Then replace the counter:

- `src/definition.ts` — `name`, `description`, `parameters` from the spec.
- `src/index.ts` — the handler, exported under exactly the tool name. Parse its arguments with Zod.
  Keep the template's answer shape `{ message, data }` (its `answer` helper): without `message` the
  agent is told only "Done", and without `data` no card is drawn.
  All I/O goes through the runtime (`files`, `fetch`, `pubsub`, `log`); the lint preset rejects
  `node:fs`, `console` and a bare `fetch`.
- `src/View.vue` — draws `selectedResult.data`. Delete it (and the `viewComponent` in `src/vue.ts`)
  only if the spec has no card.
- `src/lang/en.ts`, `src/lang/ja.ts` — the card's words.
- `README.md`, and `description` in `package.json`.

## 3. Check

```bash
yarn typecheck && yarn lint && yarn build
```

Fix every error before going on. Do not silence a rule.

## 4. Install into this workspace

Find the workspace this MulmoTerminal reads, then pack and install:

```bash
LEDGER=$(curl --noproxy localhost -s "http://localhost:${MULMOTERMINAL_PORT:-34567}/api/plugins/runtime/ledger" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).ledgerPath))')
WORKSPACE=$(dirname "$(dirname "$LEDGER")")
npm pack
npx mulmoterminal@latest plugin add ./<the .tgz npm pack printed> --yes --cwd "$WORKSPACE"
```

Always pass `--cwd`: without it the command edits a ledger in the current folder, which nothing reads.
Installing the same version again with new bytes replaces it; there is no need to bump the version.

A moment later the running server picks it up. Check:

- the server's answer to the `/api/tools` command above now names the tool;
- if it does not, `curl … /api/plugins/runtime/ledger` shows the entry with no `toolName`, and the
  server's log has a `[plugins/runtime]` line saying why. Ask the user for that line if you cannot read the log.

## 5. Try it

- **Claude Code** is told the tool list changed and sees the new tool in this session: call it
  yourself with a realistic input, and look at the card in the Canvas. In a project cell, the tool
  is in the `plugins` group: if that group is not switched on for this folder, it is not offered —
  say so and ask the user to switch it on, or to open a workspace cell.
- **Any other agent** keeps the tool list it started with: ask the user to open a new cell and try
  it there, and tell them what to ask for.
- An open MulmoTerminal page loads the new card by itself. Ask the user whether it looks right.

## 6. Change and repeat

For each change the user asks for: edit, then steps 3 and 4 again (build, pack, add), then try it
again. Keep going until the user is happy.

## 7. Hand it to other people (only if the user asks)

Start only when the user asks to share, publish or release it. Before each step that creates or
publishes something — a repository, a push, a tag, an npm publish — say what it will do and wait for a
yes. The user may stop after any step.

Ask which way, and recommend the GitHub release when they have no npm account: it needs only GitHub,
and the template already carries the workflow that builds the release.

### GitHub release

1. **GitHub login.** `gh auth status`. If it is not logged in, ask the user to run `! gh auth login`.
2. **A repository with the lockfile.** In the plugin's folder, run `git rev-parse --show-toplevel`.
   - **Not a git repository yet**: ask, then run `git init`.
   - **Already one**: everything in its history is what `--push` sends, not only the plugin. Show the user
     the top folder, `git remote -v`, the whole history (`git log --oneline`, and
     `git log --name-only --format= | sort -u` for every file it ever held). Go on only when the top
     folder IS the plugin's folder, it has no remote yet, and the user agrees with all of it; otherwise
     stop and ask how they want to proceed (a fresh folder for the plugin is the usual answer).

   The template's `.gitignore` already leaves out `node_modules/`, `dist/` and `*.tgz`.
   The files to add, by name: `package.json`, `yarn.lock` (or `package-lock.json`), `src/`, the config
   files, `.github/`, `.gitignore`, `README.md`. First show the user what that would stage —
   `git add --dry-run <those paths>` — and add and commit only after they agree with the list: the
   folder may hold files of theirs that must not go to GitHub. **The
   lockfile must be committed**: the release workflow builds from it and stops when there is none.
3. **Create it on GitHub.** Ask for the repository name and whether it is public. Then say that this
   creates `<owner>/<repo>` on GitHub and pushes every local commit to it, and run it only after the
   user says yes:

   ```bash
   gh repo create <owner>/<repo> --public --source . --push     # or --private
   ```

   A private repository can be installed only by people with a GitHub token that can read it
   (`GITHUB_TOKEN`); say so before they choose it.
4. **Tag the version.** The tag must be `v` plus `package.json`'s `version`, or the workflow refuses it:

   ```bash
   git tag v<version> && git push origin v<version>
   ```

5. **Wait for the release.** Find the run for THIS tag — a run for an earlier tag would otherwise be
   the newest. It appears a few seconds after the push, so look again until it does:

   ```bash
   for i in $(seq 1 12); do
     RUN=$(gh run list --workflow release.yml --branch v<version> --limit 1 --json databaseId --jq '.[0].databaseId // empty')
     [ -n "$RUN" ] && break; sleep 5
   done
   if [ -n "$RUN" ]; then gh run watch "$RUN" --exit-status; else echo "run: none"; fi
   ```

   When it prints `run: none`, there is no run for the tag: check the tag was pushed
   (`git ls-remote --tags origin v<version>`) and that `.github/workflows/release.yml` is in the
   repository, and tell the user.

   On a failure, `gh run view <run id> --log-failed` says why
   (no lockfile, a tag that does not match the version, another `.tgz` already on the release).
6. **Check the release holds one package.**

   ```bash
   gh release view v<version> --json assets --jq '[.assets[].name | select(endswith(".tgz"))] | length'
   ```

   It must print `1`: a host installs from the release's one `.tgz`, and refuses a release with none or
   several. Stop and tell the user otherwise.
7. **Install it the way others will.** Replace your own install with the published one, in the
   workspace from "4. Install into this workspace" (find `$WORKSPACE` again the same way if this shell no longer has it), and
   check `/api/tools` names the tool again:

   ```bash
   npx mulmoterminal@latest plugin add github:<owner>/<repo>#v<version> --yes --cwd "$WORKSPACE"
   ```

   For a private repository, put `GITHUB_TOKEN=$(gh auth token)` in front of it.

   This proves the release installs, not only that the folder builds.
8. **Give the user the text to send.** For example:

   > Install it in MulmoTerminal: Settings → Models & servers → Installed plugins, type
   > `github:<owner>/<repo>#v<version>` under Add a plugin, press Check, then Install.
   > Or in a terminal: `npx mulmoterminal@latest plugin add github:<owner>/<repo>#v<version>`.
   > MulmoClaude: `npx mulmoclaude@latest plugin add github:<owner>/<repo>#v<version>`, or its
   > Settings → Installed plugins.

   For a private repository, add what the recipient needs, or the install answers HTTP 404: access
   to the repository, and a token that can read it — in the shell for the command
   (`GITHUB_TOKEN=$(gh auth token) npx mulmoterminal@latest plugin add …`), or set when MulmoTerminal
   starts for Settings, which reads it only then.

### npm

The user runs the publish: it asks for their npm login and a one-time code, which you cannot answer.
Give them the folder and the exact command, and wait for them to say it is done:

```bash
cd <the plugin's folder> && npm publish --access public
```

Then check `npm view <npm name> version` shows the version, install it with
`npx mulmoterminal@latest plugin add <npm name> --yes --cwd "$WORKSPACE"` in the workspace from "4. Install into this workspace"
(find `$WORKSPACE` again the same way if this shell no longer has it), and give them the text to send, with `<npm name>` where the GitHub source was.

### The next version

First raise `version` in `package.json`, then change, build and try it as in steps 3–6 above. Show the
user the files to commit (with the lockfile if it changed) and ask before committing, and ask again
before pushing the commit and tagging the new version as in "Tag the version" — or have the user
`npm publish` again. Then wait for it, check it and install it as above.
People who installed it get the new version by installing the new tag or version the same way.

## Where to read more

- MulmoTerminal's plugin guide for developers: https://www.mulmoterminal.com/guide/en/plugin-development.html
- Installing plugins: https://www.mulmoterminal.com/guide/en/installed-plugins.html
