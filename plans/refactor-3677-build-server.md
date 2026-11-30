# refactor: compile the server into build/ so it runs under plain Node (#3677, step 3 of 4)

## Goal

Produce, from `yarn build`, a `build/` tree that runs under plain Node with no tsx: the server,
`common/` and the local plugins' server modules compiled with the source layout, plus the plain files
that compiled code loads by location. The launcher still runs the TypeScript source through tsx;
switching it to `build/` (and moving tsx to devDependencies) is the next step, so nothing shipped
changes here.

## Change

- `tsconfig.build-server.json` emits into `build/` (rootDir `.`). Module resolution stays `bundler`,
  inherited from `tsconfig.server.json`: under `nodenext` several dependencies' type exports do not
  resolve.
- `scripts/build-server.mjs` compiles through the TypeScript API, so it can add each local plugin's
  server entries (what its `definition.js` / `server.js` re-export) as roots. It then copies `bin/*.js`
  and `bin/*.json` (the server imports from `../bin`, and `agent-install-guides.js` loads a sibling
  JSON), `plugins/plugins.json`, and each local plugin's two shims.
- Because `bundler` does not require extensions, the script then checks the OUTPUT: every relative
  import in `build/` must name a file that exists there, or the build fails.
- `yarn build` runs it after `vite build`. `build/` is ignored by git.
- Workers: `new URL("./library-worker.js")` / `./storage-worker.js`. Under tsx a `.js` worker URL
  loads the `.ts` beside it (measured), so one spelling serves both. `workerExecArgv(entry)` adds
  `--import tsx` only when the compiled file is absent, so a compiled server never asks for tsx.
- Local plugins: their `.ts` imports carry `.js`, and the shims import `./toolDefinition.js` /
  `./execute.js` (tsx maps those to `.ts` from source). The registry reads plugins from `codePath()`,
  the running code tree: the package root from source, `build/` compiled.

## Verification

- `node --no-experimental-strip-types build/server/index.js` on a scratch HOME. Node 24 would
  otherwise run a stray `.ts` silently, which would hide an unconverted import. These all answered:
  the UI, the help, update-status, blueprints and What's-new routes, the bundled skills install, the
  retouchPhoto tool in the registry, the library index worker, and the storage-measure worker.
- Mutations: an extensionless import in a plugin file fails the build, naming the file;
  breaking `workerExecArgv`'s existence check fails its spec.

## Next step

Point `bin/` at `build/server/*.js`, ship `build/` in `files`, move tsx to devDependencies, and
verify a clean install from `npm pack` (the `package-smoke` CI job does this).
