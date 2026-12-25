// @vitest-environment node
// Runs the report workflow's own script against a `gh` that answers from files and logs what it is asked to write.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const WORKFLOWS = path.resolve(import.meta.dirname, "../../.github/workflows");
const REPORT_WORKFLOW = "report-scheduled-failure.yaml";
const REPORT_JOB = "report-failure";
const RUN_INDENT = " ".repeat(10);
const TITLE = "CI: scheduled run failed";
const RUN_URL = "https://example.test/actions/runs/1";

interface Job {
  name: string;
  status: string;
  conclusion: string;
}

const readWorkflow = (file: string): string => fs.readFileSync(path.join(WORKFLOWS, file), "utf8").replaceAll("\r\n", "\n");

const reportScript = (): string => {
  const [, body] = readWorkflow(REPORT_WORKFLOW).split(/^ {8}run: \|\n/m);
  if (body === undefined) throw new Error(`no run block in ${REPORT_WORKFLOW}`);
  return body
    .split("\n")
    .map((line) => (line.startsWith(RUN_INDENT) ? line.slice(RUN_INDENT.length) : line))
    .join("\n");
};

const FAKE_GH = `gh() {
  local filter="" previous=""
  for argument in "$@"; do
    if [ "$previous" = "--jq" ]; then filter="$argument"; fi
    previous="$argument"
  done
  case "$1 $2" in
    "run view") jq -r "$filter" "$JOBS_FILE" ;;
    "issue list") jq -r "$filter" "$ISSUES_FILE" ;;
    *) printf '%s\\n' "$@" >> "$WRITES_FILE" ;;
  esac
}`;

const finished = (name: string, conclusion: string): Job => ({ name, status: "completed", conclusion });
const OWN_JOB: Job = { name: `${REPORT_JOB} / report`, status: "in_progress", conclusion: "" };
const GREEN = [finished("Lint, typecheck, build", "success"), finished("test (ubuntu-latest, 1)", "success")];

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "report-scheduled-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const report = (jobs: readonly Job[], openIssues: readonly { number: number; title: string }[] = []): string[] => {
  const fileWith = (name: string, text: string): string => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };
  const writes = fileWith("writes.txt", "");
  execFileSync("/bin/bash", ["--noprofile", "--norc", "-c", `${FAKE_GH}\n${reportScript()}`], {
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...process.env,
      GITHUB_REPOSITORY: "owner/repo",
      WORKFLOW_NAME: "CI",
      RUN_ID: "1",
      RUN_URL,
      JOBS_FILE: fileWith("jobs.json", JSON.stringify({ jobs: [...jobs, OWN_JOB] })),
      ISSUES_FILE: fileWith("issues.json", JSON.stringify(openIssues)),
      WRITES_FILE: writes,
    },
  });
  return fs.readFileSync(writes, "utf8").split("\n").filter(Boolean);
};

// gh has its own jq, so a checkout may lack one; CI must not skip this quietly.
const cannotRun = process.platform === "win32" || (!process.env.CI && spawnSync("/bin/bash", ["-c", "command -v jq"]).status !== 0);

describe.skipIf(cannotRun)("the scheduled failure report", () => {
  it.each(["cancelled", "failure", "timed_out", "startup_failure"])("files an issue naming a job that ended %s, and only that job", (conclusion) => {
    const written = report([...GREEN, finished("test (macos-latest, 3)", conclusion)]);
    expect(written.slice(0, 2)).toEqual(["issue", "create"]);
    expect(written).toContain(TITLE);
    expect(written).toContain(RUN_URL);
    expect(written.filter((line) => line.startsWith("- "))).toEqual([`- test (macos-latest, 3): ${conclusion}`]);
  });

  it("names a job that never finished by its status", () => {
    expect(report([...GREEN, { name: "test (macos-latest, 3)", status: "queued", conclusion: "" }])).toContain("- test (macos-latest, 3): queued");
  });

  it("writes nothing when every job succeeded or was skipped", () => {
    expect(report([...GREEN, finished("optional", "skipped")])).toEqual([]);
  });

  it("comments on the open issue with exactly its title, and on no other", () => {
    const failed = [...GREEN, finished("test (macos-latest, 3)", "cancelled")];
    expect(report(failed, [{ number: 7, title: TITLE }]).slice(0, 3)).toEqual(["issue", "comment", "7"]);
    expect(report(failed, [{ number: 7, title: `Windows ${TITLE}` }]).slice(0, 2)).toEqual(["issue", "create"]);
  });
});

// The indented block of each job, by name.
const jobBlocks = (workflow: string): Map<string, string> => {
  const [, jobs] = workflow.split(/^jobs:\n/m);
  if (jobs === undefined) throw new Error("no jobs in the workflow");
  return new Map(
    jobs
      .split(/^(?= {2}[\w-]+:$)/m)
      .map((block) => [/^ {2}([\w-]+):$/m.exec(block)?.[1] ?? "", block] as const)
      .filter(([name]) => name !== ""),
  );
};

describe("every scheduled workflow", () => {
  const scheduled = fs.readdirSync(WORKFLOWS).filter((file) => /^ {2}schedule:$/m.test(readWorkflow(file)));

  it("is found", () => expect(scheduled).toEqual(expect.arrayContaining(["ci.yml", "windows-daily.yaml"])));

  it.each(scheduled)("%s calls the report after all its other jobs, whatever they ended as", (file) => {
    const blocks = jobBlocks(readWorkflow(file));
    const block = blocks.get(REPORT_JOB) ?? "";
    const lines = block.split("\n");
    const needs = /^ {4}needs: \[(.*)\]$/m.exec(block)?.[1].split(", ") ?? [];
    expect(lines).toContain(`    uses: ./.github/workflows/${REPORT_WORKFLOW}`);
    expect(lines).toContain("    if: always() && github.event_name == 'schedule'");
    expect(needs.toSorted()).toEqual([...blocks.keys()].filter((name) => name !== REPORT_JOB).toSorted());
  });
});
