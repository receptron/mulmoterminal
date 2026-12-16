// The Files pane's tabs (#2267): one editor, and a strip of files that take turns in it. Every way
// of opening a file goes through here, so "a path that already has a tab goes to that tab" holds
// for the tree, the finder, the search, a clicked terminal path and the host alike.
//
// The strip changes only AFTER the file arrived. Leaving a tab saves it (`load` flushes, as opening
// another file always has), and a save that could not land keeps the pane where it is — so the
// strip is asked about the file actually on screen, never the one that was requested.
import { computed, ref, type Ref } from "vue";
import type { FilesTabState } from "../components/filesPaneState";
import { EMPTY_STRIP, closed, openedInFront, openedInNewTab, steppedPath, tabLabels, withTab, type TabStrip } from "../components/filesTabs";
import type { OpenFile } from "./useOpenFile";

export interface FilesTabs {
  strip: Ref<TabStrip>;
  /** Open `path` in the front tab, or go to its tab. `newTab` asks for a tab of its own; `fresh` is
   *  how a file with no tab yet should come up (Preview, say) — a tab it already has wins. */
  open: (path: string, newTab?: boolean, fresh?: FilesTabState) => Promise<void>;
  close: (path: string) => Promise<void>;
  /** Close the tab in front — the last one too, which leaves the pane empty. */
  closeFront: () => Promise<void>;
  /** Put the open file down for an operation that settles the strip itself (a tree move): the front
   *  tab is then not read again on behalf of a choice called off meanwhile. False when it cannot be left. */
  putDown: () => Promise<boolean>;
  /** Bring the next (1) or previous (-1) tab forward, going round at the ends. */
  step: (step: 1 | -1) => Promise<void>;
  /** The strip with the front tab's place as it is right now, for a snapshot. */
  current: () => TabStrip;
  /** Put a remembered strip back and open its front tab. */
  restore: (strip: TabStrip, mayOpen: () => boolean) => Promise<void>;
  reset: () => void;
}

/** Opens still on their way, so closing a tab can call off the reads for its path. */
function openTickets() {
  const out = new Set<{ path: string; closed: boolean; mine: number }>();
  const begun = { n: 0 };
  return {
    /** How many opens have begun, so an attempt can tell whether a newer one started after it. */
    begun: (): number => begun.n,
    /** Run `read` with a `wanted` that turns false once `path`'s tab is closed; says whether it was. */
    during: async (path: string, read: (wanted: () => boolean) => Promise<void>): Promise<boolean> => {
      const ticket = { path, closed: false, mine: ++begun.n };
      out.add(ticket);
      try {
        await read(() => !ticket.closed);
      } finally {
        out.delete(ticket);
      }
      return ticket.closed;
    },
    /** Call off the opens for `path`; says whether one of them was the most recently started open, still pending. */
    close: (path: string): boolean => {
      const calledOff = [...out].filter((ticket) => ticket.path === path);
      calledOff.forEach((ticket) => (ticket.closed = true));
      return calledOff.some((ticket) => ticket.mine === begun.n);
    },
  };
}

type Tickets = ReturnType<typeof openTickets>;

/** The front tab's read that has not landed: the only read a called-off choice can have overtaken.
 *  Recorded rather than inferred from an empty pane, which a tree move also leaves on purpose. */
function frontReads() {
  const unlanded: { path: string | null } = { path: null };
  return {
    started: (path: string): void => {
      unlanded.path = path;
    },
    landed: (): void => {
      unlanded.path = null;
    },
    /** Still the front tab's own read: neither landed nor put down for a tree move to settle. */
    reading: (path: string): boolean => unlanded.path === path,
    /** The latest open was called off while the front tab's read was out. Being the latest, and for
     *  another path, it began after that read: the front tab is unread because of it. */
    overtaken: (calledOffLatest: boolean, front: string | null, onScreen: string | null): boolean =>
      calledOffLatest && unlanded.path !== null && unlanded.path === front && onScreen !== front,
  };
}

/** The open file as a tab, with the reader's place in it now. */
const frontOf = (file: OpenFile): FilesTabState | null =>
  file.openPath.value ? { path: file.openPath.value, showPreview: file.showPreview.value, ...file.place() } : null;

/** What opening a tab reads and moves. */
interface TabsState {
  file: OpenFile;
  strip: Ref<TabStrip>;
  opens: Tickets;
  frontRead: ReturnType<typeof frontReads>;
  inherit: InheritedView | undefined;
}

/** Open `path` as a tab without telling the pane: the callers decide whether this is a new selection. */
async function openTabIn({ file, strip, opens, frontRead, inherit }: TabsState, path: string, newTab: boolean, fresh?: FilesTabState): Promise<void> {
  const leaving = frontOf(file);
  const own = strip.value.tabs.find((tab) => tab.path === path);
  const inherited = own || fresh ? null : (inherit?.viewFor(path) ?? null);
  const closed = await opens.during(path, (wanted) =>
    file.load(path, false, own ?? fresh ?? (inherited ? { path, showPreview: inherited.showPreview } : null), wanted),
  );
  // A closed open whose path is on screen anyway was reopened, and that open records the strip.
  if (closed || file.openPath.value !== path) return;
  frontRead.landed();
  // Asked of the strip as it is NOW: a tab closed while the read was out stays closed.
  const base = leaving ? withTab(strip.value, leaving) : strip.value;
  strip.value = newTab ? openedInNewTab(base, path) : openedInFront(base, path);
  if (inherited?.showCanvas) await inherit?.landed(path);
}

/** How a file with no tab of its own, opened with nothing asked of it, comes up (#3075): the view
 *  the pane's session last chose. `viewFor` says which view, or null for the editor; `landed` puts
 *  the Canvas view up once the file is in front, since that view is not the open file's to load. */
export interface InheritedView {
  viewFor: (path: string) => { showPreview: boolean; showCanvas: boolean } | null;
  landed: (path: string) => Promise<void>;
}

/** `opening` hears every open before it starts, the file already in front included — which is the case
 *  no change of path can report (#3079: a gallery over the pane goes whenever a file is opened). */
export function useFilesTabs(file: OpenFile, inherit?: InheritedView, opening: () => void = () => {}): FilesTabs {
  const strip = ref<TabStrip>(EMPTY_STRIP);
  const opens = openTickets();
  const frontRead = frontReads();
  const tabsOf: TabsState = { file, strip, opens, frontRead, inherit };
  const openTab = (path: string, newTab = false, fresh?: FilesTabState): Promise<void> => openTabIn(tabsOf, path, newTab, fresh);

  const current = (): TabStrip => {
    const tab = frontOf(file);
    return tab ? withTab(strip.value, tab) : strip.value;
  };

  async function open(path: string, newTab = false, fresh?: FilesTabState): Promise<void> {
    opening();
    await openTab(path, newTab, fresh);
  }

  /** Open the tab the strip has in front. One whose file is gone is dropped and its neighbour tried
   *  in turn — the pane always skipped a deleted file — until a file arrives or no tab is left. A
   *  front tab whose read another open overtook is kept, unread, for that open to settle. `opening`
   *  hears the selection once: a neighbour tried later must not close what was opened meanwhile. */
  async function showFront(announce = true): Promise<void> {
    const path = strip.value.activePath;
    if (!path) return;
    const mine = opens.begun() + 1;
    frontRead.started(path);
    if (announce) opening();
    await openTab(path);
    // Another open began meanwhile: its read overtook this one, which says nothing about the file.
    // Put down meanwhile (a tree move), the tab is the move's to settle: its old path is gone on purpose.
    if (opens.begun() !== mine || !frontRead.reading(path) || file.openPath.value === path || strip.value.activePath !== path) return;
    strip.value = closed(strip.value, path);
    await showFront(false);
  }

  async function close(path: string): Promise<void> {
    const latestCalledOff = opens.close(path);
    if (path !== strip.value.activePath) {
      strip.value = closed(strip.value, path);
      // Read now, not when the called-off read answers, by which time the reader may have moved on.
      if (frontRead.overtaken(latestCalledOff, strip.value.activePath, file.openPath.value)) await showFront(false);
      return;
    }
    // Saved and emptied BEFORE the neighbour is read, so a neighbour whose file has gone cannot
    // leave the closed tab on screen.
    if (!(await file.close())) return;
    strip.value = closed(strip.value, path);
    await showFront();
  }

  async function restore(remembered: TabStrip, mayOpen: () => boolean): Promise<void> {
    // Something was opened while the tree was being put back — it is the more recent intent, and
    // takes the front tab's place as any plain open would.
    if (!mayOpen()) {
      const onScreen = file.openPath.value;
      strip.value = onScreen ? openedInFront(remembered, onScreen) : { ...remembered, activePath: null };
      return;
    }
    strip.value = remembered;
    await showFront();
  }

  async function closeFront(): Promise<void> {
    const path = strip.value.activePath;
    if (path) await close(path);
  }

  async function step(by: 1 | -1): Promise<void> {
    const path = steppedPath(strip.value, by);
    if (path) await open(path);
  }

  const putDown = (): Promise<boolean> => {
    frontRead.landed();
    return file.close();
  };

  return { strip, open, close, closeFront, putDown, step, current, restore, reset: () => (strip.value = EMPTY_STRIP) };
}

/** What the pane draws of the strip. */
export function tabStripView(strip: Ref<TabStrip>, openPath: Ref<string | null>) {
  return {
    // One tab is the pane as it always was — the header names the file. The strip is for two or more,
    // and for a lone tab that is not on screen, which would otherwise have no control at all.
    showStrip: computed(() => strip.value.tabs.length > 1 || strip.value.tabs.some((tab) => tab.path !== openPath.value)),
    // The one tab in the Tab order: the front one, or the first when none is in front — a strip whose
    // tabs are all -1 cannot be reached from the keyboard.
    focusablePath: computed(() => strip.value.activePath ?? strip.value.tabs[0]?.path ?? null),
    labels: computed(() => tabLabels(strip.value.tabs.map((tab) => tab.path))),
  };
}
