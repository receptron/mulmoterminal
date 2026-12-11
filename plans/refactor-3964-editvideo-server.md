# refactor: editVideo's server-side guards and job endings, written once (#3964, part 1 of 3)

## Problem

jscpd flags three pairs in `server/backends/media/` (code scanning alerts #281, #287, #288).
Counting the concept rather than the flagged pair found more copies:

- **the `?videoPath=` guard**: `existingVideo(req.query.videoPath)`, then a 400 when it names
  nothing. There are five routes:
  - two write the 400 inline (`editVideoAutoEdit.ts`, `editVideoWaveform.ts`);
  - three use `badVideoPath` (`editVideoOutputRoutes.ts`, and two in `editVideoRender.ts`).
- **how work that threw ended** (`signal.aborted ? cancelled : failed(briefError)`), in four
  places:
  - the output job's run;
  - the render job's run;
  - the render job's caption burn;
  - `editVideoCaptions.ts`.
- **the run's try / catch / finally** and the jobs' `status` / `cancel`, in the output and render
  jobs.

## Change

- `videoFile.ts`: `requireQueryVideo(req, res)`. It is the video `?videoPath=` names, or `null`
  once `badVideoPath` has answered. All five routes use it.
- `editVideoJobEnd.ts`:
  - `jobEnd(signal, error)`: the rule, pure. All four sites use it.
  - `settleJob(job, abort, make, done)`: runs `make` and assigns `done(await make())`. On a throw
    it assigns `jobEnd`, and it always clears `job.abort`.
  - `statusOf` / `cancelJob`.
- The routes that read `videoPath` from a body (`bodyPath`, `req.body.videoPath`) are a different
  shape and are left alone.

## Behaviour preservation

`done(await make())` keeps the old code's turn structure: the status is assigned in the same
continuation as the result. A version that awaited an async `make` wrapper would have set it one
microtask later.

The old `media/` directory was copied beside the new one and run against it:

- **Jobs.** Both job factories were driven over generated tool outcomes and cancel points. The
  status was traced after every microtask:
  - outcomes: resolve, reject, synchronous throw, never settling;
  - errors of several kinds;
  - cancel before the first turn, during, after, or never.
- **Result.** Within the tool contract (`make` / `render` resolve a value of their declared type)
  there were no differences.
- **Outside the contract**, when `render` resolves `null` or `undefined`, both still end `failed`.
  Only the error text differs: V8 names the destructured value `'object null'` where it used to
  say `'(intermediate value)'`.
- **Harness checks.** Swapping cancelled and failed in `jobEnd` produced differences, and so did
  adding one microtask before the assignment. Leaving `job.abort` set produced none. That one is
  an equivalent mutation: once a job has settled, nothing reads its controller's signal.
- **`jobEnd` and `requireQueryVideo`** were each compared with the old expression or inline block
  (real files: a video, a text file, a directory named `.mp4`, missing paths). There were no
  differences, and a mutated guard (`existingFile` for `existingVideo`) did differ.

Kept from the harnesses:

- `test/server/backends/media/editVideoJobEnd.spec.ts`. It pins both directions of `jobEnd` and
  that `settleJob` sets the status in the same turn. Break-verified by an extra microtask.
- `test/server/backends/media/requireQueryVideo.spec.ts`. It pins the accepted video and the
  rejected shapes. Break-verified with `existingFile`.

No route test covered these guards before.
