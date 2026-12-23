// @vitest-environment node
import { describe, it, expect, afterAll } from "vitest";

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { routeCall } from "../../helpers/routeCall";
import { parseIndexParam, parseLaunchRequest, normalizeAgent, workspaceForRoute } from "../../../server/routes/routeParams.js";
import { sanitizeLaunchers } from "../../../server/config/app-config.js";
import { launcherFor } from "../../../server/session/spawn/shell-command.js";
import { buildLaunchWsUrl } from "../../../src/components/wsUrl.js";
import { CLAUDE_CWD } from "../../../server/config/env.js";

// Two labels the length cap split inside a character differ only by half of one, which a URL alone
// turns into the same replacement character.
describe("a launcher label, from the page's URL to the running config", () => {
  const start = "x".repeat(39);
  const launchers = sanitizeLaunchers([
    { label: `${start}\u{20BB7}`, command: "run-a" },
    { label: `${start}\u{10400}`, command: "run-b" },
    { label: 'C & \u{1F600} "quoted" +%', command: "run-c" },
  ]);
  const commandFor = (list: typeof launchers, index: number, label: string) => {
    const url = buildLaunchWsUrl({ host: "h", secure: false, sessionId: null, launcher: { index, label } });
    const asked = parseLaunchRequest(new URL(url).searchParams);
    return launcherFor(list, asked.index, asked.label)?.command ?? null;
  };
  it("finds each one, wherever it is now", () => {
    expect(launchers.map(({ label }) => commandFor(launchers, 0, label))).toEqual(["run-a", "run-b", "run-c"]);
  });
  it("does not find its look-alike once it is gone", () => {
    expect(commandFor([launchers[0], launchers[2]], 1, launchers[1].label)).toBeNull();
  });
});

describe("parseIndexParam", () => {
  it("parses a non-negative integer", () => {
    expect(parseIndexParam("0")).toBe(0);
    expect(parseIndexParam("5")).toBe(5);
    expect(parseIndexParam("12")).toBe(12);
  });

  it("is NaN for a missing param", () => {
    expect(parseIndexParam(null)).toBeNaN();
  });

  it("is NaN for anything that isn't a bare non-negative integer", () => {
    for (const raw of ["", "-1", "1.5", "1e2", "abc", " 3", "3 ", "+3", "0x1"]) {
      expect(parseIndexParam(raw)).toBeNaN();
    }
  });
});

describe("normalizeAgent", () => {
  it("selects codex only for an exact 'codex'", () => {
    expect(normalizeAgent("codex")).toBe("codex");
  });

  it("selects antigravity only for an exact 'antigravity'", () => {
    expect(normalizeAgent("antigravity")).toBe("antigravity");
  });

  it("falls back to claude for everything else", () => {
    for (const raw of ["claude", "", "gpt", null, undefined, 5, ["codex"], { agent: "codex" }]) {
      expect(normalizeAgent(raw)).toBe("claude");
    }
  });

  // Case-sensitive on purpose: the value comes from a raw URL, and a mis-cased "CODEX"
  // starting Claude is safer than guessing.
  it("does not match a mis-cased CODEX", () => {
    expect(normalizeAgent("CODEX")).toBe("claude");
    expect(normalizeAgent("Codex")).toBe("claude");
  });
});

// The third argument, and the whole of #2133: a route that is ABOUT one session hands its own
// directory over, and a request that named none is answered about THAT instead of the workspace.
//
// Exercised through a real route rather than a stand-in `Response`, because two of the four cases
// are about what the response became — a refusal already sent, with no `cwd` returned to go on with.
const probe = express();
probe.get("/probe", (req, res) => {
  const own = typeof req.query.own === "string" ? req.query.own : undefined;
  const cwd = workspaceForRoute(req.query.cwd, res, own);
  if (cwd === null) return;
  res.json({ cwd });
});
const askProbe = routeCall(probe);
// The session's own directory is NEVER validated — that is the point of the third argument — so a
// literal is right here, and its existence is irrelevant. The two cases that NAME a directory are
// the opposite: `workspaceRequest` stats what it is given, so each needs a path whose existence is
// guaranteed on the platform running it, in the direction that case is about.
const OWN = path.join(os.tmpdir(), "a-session-directory");

// Guaranteed to EXIST. A literal will not do: `/tmp` is absolute on Windows too, so it reached
// `workspaceRequest` rather than being rejected as malformed, and 404'd on a runner with no
// `C:\tmp` (CI, test_windows).
const REAL_DIRECTORY = os.tmpdir();

// `workspaceRequest` canonicalizes a directory it accepts (#1002), so the assertion mirrors that
// rather than the raw string. What is under test is WHICH directory wins, not how it is spelled —
// and a hand-written expectation would encode one platform's spelling of the temp path.
const asAnswered = (dir: string): string => path.resolve(dir);

// Guaranteed NOT to exist, which a fixed name under the shared temp directory is not: anything
// that creates that one name — a previous run of this suite, a concurrent one, a developer
// reproducing by hand — turns the 404 case into a 200 and the assertion inverts in silence.
// Codex demonstrated it on review by creating the path and watching this spec go red.
// A freshly-made `mkdtemp` parent is empty by construction, so a child of it cannot be there.
const emptyParent = mkdtempSync(path.join(os.tmpdir(), "mt-routeparams-"));
const NO_SUCH_DIRECTORY = path.join(emptyParent, "missing");
afterAll(() => rmSync(emptyParent, { recursive: true, force: true }));

describe("workspaceForRoute", () => {
  it("answers about the session's own directory when the request named none", async () => {
    const res = await askProbe(`/probe?${new URLSearchParams({ own: OWN })}`);
    expect(res.status).toBe(200);
    expect(res.body.cwd).toBe(OWN);
  });

  // The control for the case above: same request, no session to be about. A route reporting on a
  // DIRECTORY passes nothing here and must keep the default it has always had.
  it("keeps the workspace when no own directory is offered", async () => {
    const res = await askProbe("/probe");
    expect(res.status).toBe(200);
    expect(res.body.cwd).toBe(CLAUDE_CWD);
  });

  // #1151 from the other side: a caller that NAMED a directory is asking about that directory, so
  // the session's own must not quietly replace it — not even when the two disagree, which is
  // exactly what a resume somewhere else produces.
  it("lets an explicit ?cwd= win over the session's own directory", async () => {
    const res = await askProbe(`/probe?${new URLSearchParams({ cwd: REAL_DIRECTORY, own: OWN })}`);
    expect(res.status).toBe(200);
    expect(res.body.cwd).toBe(asAnswered(REAL_DIRECTORY));
  });

  // An own directory is a DEFAULT, never a rescue: a `?cwd=` that cannot name a directory is still
  // a malformed request, and a missing one is still a 404. Answering either from the session's own
  // directory would turn a refusal into a plausible-looking wrong answer.
  it("still refuses an unusable ?cwd= rather than falling back to the session's own", async () => {
    const relative = await askProbe(`/probe?${new URLSearchParams({ cwd: "relative/path", own: OWN })}`);
    expect(relative.status).toBe(400);
    expect(relative.body.cwd).toBe("relative/path");
    const gone = await askProbe(`/probe?${new URLSearchParams({ cwd: NO_SUCH_DIRECTORY, own: OWN })}`);
    expect(gone.status).toBe(404);
    expect(gone.body.cwd).toBe(NO_SUCH_DIRECTORY); // the REQUESTED path, echoed back by the refusal
  });
});
