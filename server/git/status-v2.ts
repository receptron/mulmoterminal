// What `git status --porcelain=v2 --branch` says, read into the parts of a GitStatus: one git
// process instead of the four or five the branch, the dirty count and ahead/behind otherwise take.
// Pure: the caller runs git.
//
// The header lines start with "# ": `branch.head` is the branch or "(detached)", and
// `branch.ab +<ahead> -<behind>` is there only when the upstream resolves (a tracking branch whose
// remote branch is gone prints `branch.upstream` but no `branch.ab`). Every other non-blank line is
// one entry — changed, renamed, unmerged or untracked — exactly the lines `--porcelain` (v1) lists.

export interface StatusV2 {
  branch: string | null;
  detached: boolean;
  dirty: number;
  ahead: number;
  behind: number;
  upstream: boolean;
}

const DETACHED = "(detached)";
const AB = /^# branch\.ab \+(\d+) -(\d+)$/;

const headOf = (lines: readonly string[]): string | null => {
  const line = lines.find((each) => each.startsWith("# branch.head "));
  return line === undefined ? null : line.slice("# branch.head ".length);
};

/** The status, or null when the text has no `branch.head` line (not what `--branch` prints). */
export function parseStatusV2(stdout: string): StatusV2 | null {
  const lines = stdout.split("\n").filter((line) => line.trim());
  const head = headOf(lines);
  if (head === null) return null;
  const ab = lines.map((line) => AB.exec(line)).find((match) => match !== null);
  return {
    branch: head === DETACHED ? null : head,
    detached: head === DETACHED,
    dirty: lines.filter((line) => !line.startsWith("# ")).length,
    ahead: ab ? Number(ab[1]) : 0,
    behind: ab ? Number(ab[2]) : 0,
    upstream: ab !== undefined,
  };
}
