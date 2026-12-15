// Links a URL an agent broke at its box edge as one URL (#4062), ahead of WebLinksAddon: xterm drops
// a later provider's link where it overlaps an earlier one's, so the addon's link to the first half
// of such a URL gives way. A URL only xterm wrapped, one on a single row, and one whose joined rows
// run past eight get no link from here, and stay the addon's.
import type { ILink, ILinkProvider, Terminal } from "@xterm/xterm";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { readRowsAround } from "./terminalFilePathLinkProvider";
import { wrappedUrlLinks } from "./terminalUrlRows";

const MAIN_BUTTON = 0;

export const openUrlInNewTab = (url: string): void => {
  window.open(url, "_blank", "noopener,noreferrer");
};

/** The terminal's plain-URL links: the wrapped-URL provider, then the addon, in that order. */
export function registerUrlLinks(term: Terminal, open: (url: string) => void = openUrlInNewTab): void {
  term.registerLinkProvider(createWrappedUrlLinkProvider(term, open));
  term.loadAddon(new WebLinksAddon());
}

export function createWrappedUrlLinkProvider(term: Terminal, open: (url: string) => void): ILinkProvider {
  return {
    provideLinks(bufferLineNumber: number, callback: (links: ILink[] | undefined) => void): void {
      const around = readRowsAround(term, bufferLineNumber);
      if (!around) return callback(undefined);
      const { rows, at, firstLine } = around;
      const links: ILink[] = wrappedUrlLinks(rows, at).map((link) => ({
        text: link.text,
        range: { start: { x: link.start.x, y: firstLine + link.start.row }, end: { x: link.end.x, y: firstLine + link.end.row } },
        decorations: { pointerCursor: true, underline: true },
        activate: (event: MouseEvent) => {
          if (event.button === MAIN_BUTTON) open(link.text);
        },
      }));
      callback(links.length ? links : undefined);
    },
  };
}
