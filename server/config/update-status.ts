// What is running and whether anything newer exists: the header badge's "update available" and
// the Settings version line read the same answer. The server runs the check itself (shared
// computeUpdateInfo) rather than reading a launcher-written file, because under `yarn dev` the
// launcher isn't in the loop — only the server is. Recomputed on each start so it reflects the
// current checkout (a `git pull` clears the notice on the next restart), and again on a timer
// while the server runs, because an `npx …@latest` start is current by definition and would
// otherwise never be told a release shipped (#1821 — see startUpdateStatusRefresh below).
// Nothing is latched at the first check, opt-out included; the probe is background and
// best-effort.
import { createRequire } from "node:module";
import { computeUpdateInfo, readInstallInfo, isUpdateCheckDisabled } from "../../bin/update-check.js";
import { isRecord } from "../../common/isRecord.js";
import type { UpdateStatus } from "../../common/updateStatus.js";
import { PACKAGE_ROOT, packagePath } from "../infra/fs/package-root.js";

const PKG_DIR = PACKAGE_ROOT;
// Our OWN package.json, read through require so the version is available without a JSON import
// assertion. Validated rather than asserted: a build that ships a package.json without a version
// should say so here, not hand `undefined` to the update check as though it were a version.
const pkg: unknown = createRequire(import.meta.url)(packagePath("package.json"));
const VERSION = isRecord(pkg) && typeof pkg.version === "string" ? pkg.version : "0.0.0";

// The version is known synchronously, so it is served from the first request on. Every other
// field is a placeholder until the probe lands — including `install`, which needs a git call to
// decide — and `ready` is how the client knows not to read them yet.
let cached: UpdateStatus = { ready: false, install: "npm", version: VERSION, commit: null, latest: null, notice: null };
export function getUpdateStatus(): UpdateStatus {
  return cached;
}

// Populate the in-memory status the route serves. Call fire-and-forget at startup. Best-effort —
// a failure leaves the last good value rather than disrupting the server.
//
// The opt-out silences the update NOTICE, not the version display: a user who turned off the
// nagging still needs to be able to read which build they are on, and the local probe that
// answers that reaches no network.
export async function refreshUpdateStatus(): Promise<void> {
  try {
    cached = isUpdateCheckDisabled(process.env)
      ? { ready: true, ...(await readInstallInfo(PKG_DIR, VERSION)), latest: null, notice: null }
      : { ready: true, ...(await computeUpdateInfo(PKG_DIR, VERSION)) };
  } catch {
    // best-effort — keep the last good value
  }
}

// Hours rather than minutes: one registry request per tick, against a `latest` that changes at
// most a few times a day.
const REFRESH_INTERVAL_MS = 3 * 60 * 60_000;

// Check at startup, then keep checking. The repeat is what makes the check mean anything for the
// install the README recommends: `npx mulmoterminal@latest` resolves the registry's latest as it
// starts, so a startup-only check compares a version against itself and can only ever answer "up
// to date" — and this server is designed to stay up for days, so no restart comes to re-ask
// (#1821). `unref` so the timer never holds the process open.
export function startUpdateStatusRefresh(): void {
  void refreshUpdateStatus();
  setInterval(() => void refreshUpdateStatus(), REFRESH_INTERVAL_MS).unref();
}
