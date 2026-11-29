// How the "Sort order" section turns a click into `orderPriority` writes (#3635).
//
// Users group ranks into blocks of a thousand (one family of repos in the 0s, another in the 2000s)
// and slot a project in between two others by hand (65 between 60 and 80). So a move never
// renumbers: up/down swaps two rows' values, which leaves the set of values — and every gap — as it
// was, and crossing into another block is a separate, deliberate action.

export const PRIORITY_BLOCK_SIZE = 1000;
// The spacing a row gets when it is appended to a block, so the next one can be slotted in after it.
export const PRIORITY_APPEND_STEP = 10;

export interface RankedDir {
  path: string;
  priority: number | null;
}

export interface PriorityBlock {
  /** `Math.floor(priority / PRIORITY_BLOCK_SIZE)`: 0 for 0..999, 2 for 2000..2999, -1 for -1000..-1. */
  block: number;
  dirs: RankedDir[];
}

export interface PriorityLayout {
  blocks: PriorityBlock[];
  unset: RankedDir[];
}

/** One file to write: this directory's new rank. An empty list of these means the move is not possible. */
export interface PriorityWrite {
  path: string;
  priority: number;
}

export type MoveDirection = "up" | "down";

export const blockOf = (priority: number): number => Math.floor(priority / PRIORITY_BLOCK_SIZE);

const blockStart = (block: number): number => block * PRIORITY_BLOCK_SIZE;
const blockEnd = (block: number): number => blockStart(block + 1) - 1;

/** Group directories already in display order (`orderByDirPriority`) by block, keeping that order. */
export function layoutByBlock(ordered: readonly RankedDir[]): PriorityLayout {
  const blocks: PriorityBlock[] = [];
  ordered.forEach((dir) => {
    if (dir.priority === null) return;
    const block = blockOf(dir.priority);
    const last = blocks.at(-1);
    if (last && last.block === block) last.dirs.push(dir);
    else blocks.push({ block, dirs: [dir] });
  });
  return { blocks, unset: ordered.filter((dir) => dir.priority === null) };
}

const usedPriorities = (layout: PriorityLayout): Set<number> =>
  new Set(layout.blocks.flatMap((b) => b.dirs.flatMap((d) => (d.priority === null ? [] : [d.priority]))));

const rankOf = (dir: RankedDir | undefined): number | null => dir?.priority ?? null;

/** Move a row one place inside its block. Empty at the block's edge, for an unset row, or when no
 *  write can put exactly these two rows in the new order. */
export function moveWithinBlock(layout: PriorityLayout, path: string, direction: MoveDirection): PriorityWrite[] {
  const holder = layout.blocks.find((b) => b.dirs.some((d) => d.path === path));
  if (!holder) return [];
  const index = holder.dirs.findIndex((d) => d.path === path);
  const top = direction === "up" ? index - 1 : index;
  const sinking = holder.dirs[top];
  const rising = holder.dirs[top + 1];
  if (top < 0 || !sinking || !rising || sinking.priority === null || rising.priority === null) return [];
  const pair: AdjacentPair = {
    sinking: { path: sinking.path, priority: sinking.priority },
    rising: { path: rising.path, priority: rising.priority },
    above: rankOf(holder.dirs[top - 1]) ?? blockStart(holder.block) - 1,
    below: rankOf(holder.dirs[top + 2]) ?? blockEnd(holder.block) + 1,
  };
  return reorderPair(pair, usedPriorities(layout), holder.dirs);
}

interface AdjacentPair {
  /** The upper row now, which ends up below. */
  sinking: PriorityWrite;
  /** The lower row now, which ends up above. */
  rising: PriorityWrite;
  /** The rank just above the pair — or one below the block's first value — which nothing may tie. */
  above: number;
  /** The rank just below the pair — or one past the block's last value. */
  below: number;
}

// A swap keeps every value in use, so it is the first choice — but only when neither value is shared
// with a third row: rows on one value keep the order the launcher holds them in, so a swap that ties
// a row with a stranger would leave the result to that order. Otherwise ONE of the pair takes a free
// integer strictly between its new neighbours, which nothing else can tie.
function reorderPair(pair: AdjacentPair, used: Set<number>, rows: readonly RankedDir[]): PriorityWrite[] {
  const { sinking, rising } = pair;
  const sharedWithAnother = (value: number) => rows.filter((d) => d.priority === value).length > 1;
  if (sinking.priority !== rising.priority && !sharedWithAnother(sinking.priority) && !sharedWithAnother(rising.priority)) {
    return [
      { path: rising.path, priority: sinking.priority },
      { path: sinking.path, priority: rising.priority },
    ];
  }
  const risen = freeBetween(pair.above, sinking.priority, used, "highest");
  if (risen !== null) return [{ path: rising.path, priority: risen }];
  const sunk = freeBetween(rising.priority, pair.below, used, "lowest");
  return sunk === null ? [] : [{ path: sinking.path, priority: sunk }];
}

// An unused integer strictly between `low` and `high`, the one nearest the side the row came from.
function freeBetween(low: number, high: number, used: Set<number>, nearest: "highest" | "lowest"): number | null {
  const span = Math.max(0, high - low - 1);
  const candidates = [...Array(span).keys()].map((offset) => (nearest === "highest" ? high - 1 - offset : low + 1 + offset));
  return candidates.find((candidate) => !used.has(candidate)) ?? null;
}

/** Put a row — ranked or not — at the end of `block`. Empty when it is already there, or the block
 *  has no free integer after its last row. */
export function moveToBlock(layout: PriorityLayout, path: string, block: number): PriorityWrite[] {
  const target = layout.blocks.find((b) => b.block === block);
  const others = (target?.dirs ?? []).filter((d) => d.path !== path);
  const last = rankOf(others.at(-1));
  const current = target?.dirs.find((d) => d.path === path);
  if (current && current === target?.dirs.at(-1)) return [];
  const priority = last === null ? blockStart(block) : appendedRank(last, block, usedPriorities(layout));
  return priority === null ? [] : [{ path, priority }];
}

// Last + step when that stays in the block; otherwise the highest free integer above the last, so a
// crowded block still takes one more before it says no.
function appendedRank(last: number, block: number, used: Set<number>): number | null {
  const stepped = last + PRIORITY_APPEND_STEP;
  if (stepped <= blockEnd(block) && !used.has(stepped)) return stepped;
  const free = [...Array(blockEnd(block) - last).keys()].map((offset) => blockEnd(block) - offset).find((candidate) => !used.has(candidate));
  return free ?? null;
}

/** The blocks a row can be moved to: every block in use, plus the one after the last, so a new
 *  family can be started. Only block 0 when nothing is ranked yet. */
export function blockChoices(layout: PriorityLayout): number[] {
  const inUse = layout.blocks.map((b) => b.block);
  const next = inUse.length === 0 ? 0 : Math.max(...inUse) + 1;
  return [...new Set([...inUse, next])].sort((a, b) => a - b);
}
