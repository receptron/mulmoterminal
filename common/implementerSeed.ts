// The implementer's first prompt: the server types it, and the page shows it when it may not have arrived (#4308).
/** The implementer's first turn. Prose rather than a `/skill` line, which codex and copilot do not read. */
export function implementerSeed(request: { repo: string; issue: number }, parent: string | null): string {
  const starter = parent === null ? "The issue queue started you and follows your PR." : `Session ${parent} started you and is told when you finish or stop.`;
  return [
    `Use the "mulmoterminal-issue-to-merge" skill to take ${request.repo}#${request.issue} (https://github.com/${request.repo}/issues/${request.issue}) to merge, working in this directory, which is the issue's worktree. Work on the branch it is on and open the PR from that branch: it is how your PR is followed.`,
    `${starter} Ask your questions here, in this session: the user answers them in this cell.`,
  ].join("\n\n");
}

/** What it is told when it goes on after its session stopped. Whole, since its conversation may be gone, or never have had the first prompt. */
export const goOnSeed = (request: { repo: string; issue: number }, parent: string | null): string =>
  [
    `The work on ${request.repo}#${request.issue} in this directory was interrupted. Go on from where it stopped: first look at what is there already, in your conversation, in the uncommitted changes and commits of this branch here and on GitHub, and in its pull request if it has one. Keep all of it. A review round that was under way may be lost: when no result of it comes and none is under way, ask for it again. This is the task:`,
    implementerSeed(request, parent),
  ].join("\n\n");
