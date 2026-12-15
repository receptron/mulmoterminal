// A URL an agent broke at the right edge of its box (#4062), read the way #3920 reads a file path:
// the rows joined at that seam, and a link kept only where a URL actually crosses it.
import { TERMINAL_URL, URL_BODY_CHARS, isAddonUrl } from "../../common/terminalUrl";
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
const URL_AT_START = /^(?:https?|HTTPS?):\/\//;

// An agent's box indents what follows a break, and a word-wrapper splits only a word wider than its
// box: so the two runs must be wider than the indented row could hold. A short URL ending at the
// edge with a word below it stays a URL and a word, and so does one followed by another URL.
// Ambiguous still, and joined: a URL that ends within the edge slack, followed by an indented word
// that together with it overflows the row; the screen holds nothing to tell those apart.
const joinsAcrossBreak = (seam: Seam): boolean =>
  seam.indent > 0 && !URL_AT_START.test(seam.head) && seam.tailColumns + seam.headColumns > seam.nextRowColumns - RIGHT_EDGE_SLACK_COLUMNS;

export const urlRowRule: RowLinkRule = {
  find: (line) =>
    [...line.matchAll(URLS)].filter((hit) => isAddonUrl(hit[0])).map((hit) => ({ start: hit.index, end: hit.index + hit[0].length, text: hit[0] })),
  runAtEnd: new RegExp(`${URL_BODY_CHARS}$`),
  runAtStart: new RegExp(`^${URL_BODY_CHARS}`),
  // Any run may: a seam no URL crosses is cut again once the URLs are found, and the box edge can
  // fall inside the scheme itself (`htt` / `ps://…`), where the tail holds no URL yet.
  tailCanContinue: () => true,
  seamJoins: joinsAcrossBreak,
};

// xterm's own soft wrap is the addon's to link; only a break the agent made is this one's.
const crossesAgentBreak = (rows: TerminalRow[], link: RowLink): boolean =>
  Array.from({ length: link.end.row - link.start.row }, (_unused, offset) => rows[link.start.row + offset + 1]).some(
    (below) => below !== undefined && !below.isWrapped,
  );

// The rows are read at most MAX_JOINED_ROWS each way from the hovered one, so a longer URL would
// come out as a different prefix from each row; it is left to the addon instead, from every row.
const withinReach = (link: RowLink): boolean => link.end.row - link.start.row < MAX_JOINED_ROWS;

/** The URLs on row `at` that run on past an agent's break at the right edge. */
export function wrappedUrlLinks(rows: TerminalRow[], at: number): RowLink[] {
  return computeRuleLinks(rows, at, urlRowRule).filter((link) => crossesAgentBreak(rows, link) && withinReach(link));
}
