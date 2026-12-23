// The cells whose worktree is being removed. Such a cell has ended its terminal and still waits for the answer, so to
// the grid it looks like one left without a terminal.
const removing = new Set<string>();

export const isRemovingWorktree = (slotKey: string): boolean => removing.has(slotKey);

/** `remove`, with the cell of `slotKey` counted as removing its worktree until it has settled. */
export async function whileRemovingWorktree(slotKey: string, remove: () => Promise<void>): Promise<void> {
  removing.add(slotKey);
  try {
    await remove();
  } finally {
    removing.delete(slotKey);
  }
}
