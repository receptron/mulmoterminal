// Linkify file paths in the output, scoped to the session's live cwd (read lazily, since
// it's learned after connect). The grid's right pane gets first refusal, so a
// click can land NEXT to the terminal it came from; failing that, a document or an image
// opens in a new tab through the file routes, and source opens in the app's own Files view.
//
// A right-click over a link opens a menu instead (#3238): the provider says which link the
// pointer is over, and the terminal element's `contextmenu` hands that to the one menu the app
// mounts. Off a link the browser's own menu is left alone.
import type { Terminal } from "@xterm/xterm";
import { createFilePathLinkProvider } from "./terminalFilePathLinkProvider";
import { openOutsideFile, tryOpenInPane } from "./filesPaneOpener";
import { pathWithinCwd } from "./pathWithinCwd";
import { filesGotoFile } from "./useFilesView";
import { closeLinkMenu, linkMenuRequest, requestLinkMenu, type HoveredLink, type LinkMenuRequest } from "./terminalLinkMenu";
import type { FileLocation } from "../../common/filePathLocation";

/** What a terminal's links left behind, to forget when the terminal goes: the hover, and the menu
 *  if it is the one this terminal asked for — never another terminal's. */
const forgetters = new WeakMap<Terminal, () => void>();

export function forgetFilePathLinks(term: Terminal): void {
  forgetters.get(term)?.();
  forgetters.delete(term);
}

/** Where the terminal's links come from, read at click time: the session's cwd, and the session
 *  itself — the cell a click came from (#3238). Both are learned after connect and can change. */
export interface LinkOrigin {
  cwd: () => string | null;
  session: () => string | null;
  /** The remote host the terminal runs on (#3506), null for this machine. */
  host: string | null;
}

// What a click falls back to once the pane declines: a tab or the Files view, both reading this
// machine's disk — so a remote cell's path has none, and only one under its directory is a link.
export const localRoutes = {
  openUrl: (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  },
  openInFiles: (filePath: string, cwd: string, location?: FileLocation) => filesGotoFile(cwd, filePath, location),
  openOutside: openOutsideFile,
};
export const noRoutes = { openUrl: () => {}, openInFiles: () => {}, openOutside: () => {} };
const underCwd = (text: string, cwd: string): boolean => pathWithinCwd(text, cwd) !== null;

export function registerFilePathLinks(term: Terminal, origin: LinkOrigin): void {
  let hovered: HoveredLink | null = null;
  let asked: LinkMenuRequest | null = null;
  forgetters.set(term, () => {
    hovered = null;
    if (asked !== null && linkMenuRequest.value === asked) closeLinkMenu();
    asked = null;
  });
  term.registerLinkProvider(
    createFilePathLinkProvider(term, origin.cwd, {
      ...(origin.host === null ? localRoutes : noRoutes),
      openInPane: (filePath, cwd, location, newTab) => tryOpenInPane(filePath, cwd, location, newTab, origin.session(), origin.host),
      ...(origin.host === null ? {} : { linkable: underCwd }),
      onHover: (link) => {
        hovered = link;
      },
    }),
  );
  // After term.open(): the element exists only then, and this is called from the wiring that runs
  // once per terminal built.
  term.element?.addEventListener("contextmenu", (event) => {
    if (!hovered) return;
    event.preventDefault();
    asked = { ...hovered, session: origin.session(), host: origin.host, point: { top: event.clientY, left: event.clientX } };
    requestLinkMenu(asked);
  });
}
