import { computed, type ComputedRef, type Ref } from "vue";
import type { RightPane } from "./gridCell";
import type { RowMenuModel } from "./thumbnailRowMenu";

// What each cell already receives: all four are GRID state (see GridCellProps), which is why every
// cell type forwards exactly the same set.
export interface CellChromeSource {
  expanded: boolean;
  rightPane?: RightPane | null | undefined;
  canvasAvailable?: boolean | undefined;
  collectionsAvailable?: boolean | undefined;
  hideExpand?: boolean | undefined;
}

// The booleans are resolved rather than passed through as `boolean | undefined`: under
// `exactOptionalPropertyTypes` an explicit `undefined` is not assignable to CellChromeButtons'
// optional booleans, and it reads every one of them as a truthiness test — so absent and false
// were already the same answer there.
export interface CellChromeProps {
  expanded: boolean;
  rightPane: RightPane | null;
  canvasAvailable: boolean;
  collectionsAvailable: boolean;
  hideExpand: boolean;
}

// EVERY event CellChromeButtons can raise, minus the ones a cell binds itself (`toggle-park`,
// which only a session terminal has). A button whose event is missing HERE is dead: the cell
// binds `v-on="chromeEvents"`, so an emit with no entry is dropped silently — the grid's own
// handler waits for something nothing ever sends it. That is what happened to the collections
// button, which shipped in #1573 and never once opened the pane. `cellChromeEventsAreComplete`
// in the spec pins the two lists together so the next button cannot repeat it.
export type CellChromeEvent = "toggle-expand" | "toggle-canvas" | "toggle-tools" | "toggle-collections" | "toggle-prompts" | "toggle-transcript" | "close";

// Every event that is a PLAIN forward, which is all of them but `close` — the one a cell may want
// to intercept. Spelling them once means a new button reaches both bindings together; when each
// spelled its own set, the two could disagree and only the cell type nobody opened would show it.
type CellChromeToggle = Exclude<CellChromeEvent, "close">;

const toggleForwards = (emit: (event: CellChromeToggle) => void): Record<CellChromeToggle, () => void> => ({
  "toggle-expand": () => emit("toggle-expand"),
  "toggle-canvas": () => emit("toggle-canvas"),
  "toggle-tools": () => emit("toggle-tools"),
  "toggle-collections": () => emit("toggle-collections"),
  "toggle-prompts": () => emit("toggle-prompts"),
  "toggle-transcript": () => emit("toggle-transcript"),
});

// Bound as two objects rather than spelled out in each template.
//
// The command, launcher and terminal cells wired the same four props and the same five events, and
// TerminalCell did it twice (its cockpit header and its normal header) — four copies that all had
// to agree, so adding a fifth button meant remembering every one of them.
//
// `close` is the one that genuinely differs: TerminalCell's confirms before tearing down a live
// session (#826). So it is a parameter rather than an assumption, and the default is the plain
// forward the other two want.
export function cellChromeBinding(
  source: CellChromeSource,
  emit: (event: CellChromeEvent) => void,
  close: () => void = () => emit("close"),
): { chromeProps: ComputedRef<CellChromeProps>; chromeEvents: Record<CellChromeEvent, () => void> } {
  return {
    chromeProps: computed(() => ({
      expanded: source.expanded,
      rightPane: source.rightPane ?? null,
      canvasAvailable: source.canvasAvailable ?? false,
      // Absent means NOT available, so a cell type that forgets to forward it hides the button
      // rather than offering one onto a store its agent cannot reach.
      collectionsAvailable: source.collectionsAvailable ?? false,
      // Absent means the button STAYS, which is why the flag is negative: enlarging is what a cell
      // can always do, and only the collection pane takes it away (#2001).
      hideExpand: source.hideExpand ?? false,
    })),
    chromeEvents: {
      ...toggleForwards(emit),
      close,
    },
  };
}

// The other half of the same idea, for CellShell: a non-agent cell forwards every event the shell
// raises straight up to the grid, unchanged. One object so the two callers do not each re-spell
// seven identical handlers — which is exactly what CellShell was extracted to stop.
export type CellShellEvent = CellChromeEvent | "move" | "open-files";

export function cellShellEvents(emit: {
  (event: CellChromeEvent | "open-files"): void;
  (event: "move", dir: -1 | 1): void;
}): Record<CellChromeEvent | "open-files", () => void> & { move: (dir: -1 | 1) => void } {
  return {
    ...toggleForwards(emit),
    close: () => emit("close"),
    // The path menu's Browse files: the grid opens this cell's pane — beside it if it is enlarged,
    // to the right of the grid if it is tiled.
    "open-files": () => emit("open-files"),
    move: (dir: -1 | 1) => emit("move", dir),
  };
}

// The CellShell inputs a command cell and a launcher cell pass straight through from the grid, as they are: what each
// runs, where, and what its idle dot is called stay in the cell's own template. Vue has already made the boolean props
// true or false (an absent one is false), which is why they are booleans here and not optional.
export interface CellShellGridSource {
  expanded: boolean;
  rightPane?: RightPane | null | undefined;
  canvasAvailable: boolean;
  collectionsAvailable: boolean;
  home: string | null;
  defaultCwd?: string | null | undefined;
  reorderable: boolean;
  rowMenu?: RowMenuModel | null | undefined;
  remoteHost?: string | null | undefined;
}

export interface CellShellGridProps {
  expanded: boolean;
  rightPane: RightPane | null | undefined;
  canvasAvailable: boolean;
  collectionsAvailable: boolean;
  home: string | null;
  defaultCwd: string | null | undefined;
  reorderable: boolean;
  thumbnail: boolean;
  rowMenu: RowMenuModel | null | undefined;
  // A remote program's directory is not this machine's, so the panes that would open it are hidden.
  panesHidden: boolean;
}

export function cellShellGridProps(cell: CellShellGridSource, thumbnail: Ref<boolean>): ComputedRef<CellShellGridProps> {
  return computed(() => ({
    expanded: cell.expanded,
    rightPane: cell.rightPane,
    canvasAvailable: cell.canvasAvailable,
    collectionsAvailable: cell.collectionsAvailable,
    home: cell.home,
    defaultCwd: cell.defaultCwd,
    reorderable: cell.reorderable,
    thumbnail: thumbnail.value,
    rowMenu: cell.rowMenu,
    panesHidden: !!cell.remoteHost,
  }));
}
