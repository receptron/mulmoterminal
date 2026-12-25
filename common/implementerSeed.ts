// The implementer's first prompt: the server types it, and the page shows it when it may not have arrived (#4308).
/** The implementer's first turn. Prose rather than a `/skill` line, which codex and copilot do not read. */
export function implementerSeed(request: { repo: string; issue: number }, parent: string | null): string {
  const starter = parent === null ? "The issue queue started you and follows your PR." : `Session ${parent} started you and is told when you finish or stop.`;
  return [
    `Use the "mulmoterminal-issue-to-merge" skill to take ${request.repo}#${request.issue} (https://github.com/${request.repo}/issues/${request.issue}) to merge, working in this directory, which is the issue's worktree. Work on the branch it is on and open the PR from that branch: it is how your PR is followed.`,
    `${starter} Ask your questions here, in this session: the user answers them in this cell.`,
  ].join("\n\n");
}
