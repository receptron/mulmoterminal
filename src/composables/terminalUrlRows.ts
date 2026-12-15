// A URL an agent broke at the right edge of its box (#4062), read the way #3920 reads a file path:
// the rows joined at that seam, and a link kept only where a URL actually crosses it.
import { TERMINAL_URL, URL_BODY_CHARS, carriesUserInfo, isAddonUrl } from "../../common/terminalUrl";
import {
  computeRuleLinks,
  MAX_JOINED_ROWS,
  RIGHT_EDGE_SLACK_COLUMNS,
  type RowLink,
  type RowLinkRule,
  type Seam,
  type TerminalRow,
} from "./terminalWrappedRows";

const URLS = new RegExp(TERMINAL_URL.source, "g");
// Any case: a seam is refused for every spelling a URL can start with, whether or not the one-row
// pattern links that spelling.
const SCHEME = /https?:\/\//i;

// An agent's box indents what follows a break, and a word-wrapper splits only a word wider than its
// box: so the two runs must be wider than the indented row could hold. A short URL ending at the
// edge with a word below it stays a URL and a word. A leading run below the break that holds a
// scheme (`https://…`, `[https://…]`) is another URL, never a continuation; the cost is a URL
// carrying an unencoded one in its query, which then is not joined there.
// Whitespace written after the URL (an ideographic or no-break space too) is a separator, unlike the
// unwritten cells an agent leaves.
// Ambiguous still, and joined: a URL that ends within the edge slack with nothing written after it,
// followed by an indented word that together with it overflows the row; the screen holds nothing
// to tell those apart.
const joinsAcrossBreak = (seam: Seam): boolean =>
  seam.indent > 0 &&
  !seam.spaceWrittenAfterTail &&
  !SCHEME.test(seam.head) &&
  seam.tailColumns + seam.headColumns > seam.nextRowColumns - RIGHT_EDGE_SLACK_COLUMNS;

export const urlRowRule: RowLinkRule = {
  find: (line) =>
    [...line.matchAll(URLS)].filter((hit) => isAddonUrl(hit[0])).map((hit) => ({ start: hit.index, end: hit.index + hit[0].length, text: hit[0] })),
  runAtEnd: new RegExp(`${URL_BODY_CHARS}$`),
  runAtStart: new RegExp(`^${URL_BODY_CHARS}`),
  // Any run may: a seam no URL crosses is cut again once the URLs are found, and the box edge can
  // fall inside the scheme itself (`htt` / `ps://…`), where the tail holds no URL yet.
  tailCanContinue: () => true,
  seamJoins: joinsAcrossBreak,
  // The rows are read at most MAX_JOINED_ROWS each way from the hovered one, so from inside a longer
  // chain each row would see a different prefix; none of its rows links instead, and every one of
  // them falls back to what the addon links on its own row.
  maxJoinedRows: MAX_JOINED_ROWS,
  wideGlyphBreaks: true,
};

// xterm's own soft wrap is the addon's to link; only a break the agent made is this one's.
const crossesAgentBreak = (rows: TerminalRow[], link: RowLink): boolean =>
  Array.from({ length: link.end.row - link.start.row }, (_unused, offset) => rows[link.start.row + offset + 1]).some(
    (below) => below !== undefined && !below.isWrapped,
  );

// What the seam rule cannot see: a second scheme split across rows of its own (`[https:/`, `/b.co`).
// Joined text naming two destinations opens neither; the chain is left to the addon instead.
// And a word joined after a complete host can turn it into a user name (`example.com` + `@evil.org`),
// moving the destination to another host; a joined URL naming a user is left to the addon.
const namesOneDestination = (link: RowLink): boolean => !SCHEME.test(link.text.slice(1)) && !carriesUserInfo(link.text);

/** The URLs on row `at` that run on past an agent's break at the right edge. */
export function wrappedUrlLinks(rows: TerminalRow[], at: number): RowLink[] {
  return computeRuleLinks(rows, at, urlRowRule).filter((link) => crossesAgentBreak(rows, link) && namesOneDestination(link));
}
