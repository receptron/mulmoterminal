// A URL an agent broke at the right edge of its box (#4062), read the way #3920 reads a file path:
// the rows joined at that seam, and a link kept only where a URL actually crosses it.
import { TERMINAL_URL, URL_BODY_CHARS } from "../../common/terminalUrl";
import { computeRuleLinks, RIGHT_EDGE_SLACK_COLUMNS, type RowLink, type RowLinkRule, type TerminalRow } from "./terminalWrappedRows";

const URLS = new RegExp(TERMINAL_URL.source, "g");

export const urlRowRule: RowLinkRule = {
  find: (line) => [...line.matchAll(URLS)].map((hit) => ({ start: hit.index, end: hit.index + hit[0].length, text: hit[0] })),
  runAtEnd: new RegExp(`${URL_BODY_CHARS}$`),
  runAtStart: new RegExp(`^${URL_BODY_CHARS}`),
  // Any run may: a seam no URL crosses is cut again once the URLs are found, and the box edge can
  // fall inside the scheme itself (`htt` / `ps://…`), where the tail holds no URL yet.
  tailCanContinue: () => true,
  // A word-wrapper splits a word only when it is wider than the box. So a short URL that happens to
  // end at the edge, with a word on the next row, is two words — not one URL with the word glued on.
  seamJoins: (tail, head, columns) => tail.length + head.length > columns - RIGHT_EDGE_SLACK_COLUMNS,
};

// xterm's own soft wrap is the addon's to link; only a break the agent made is this one's.
const crossesAgentBreak = (rows: TerminalRow[], link: RowLink): boolean =>
  Array.from({ length: link.end.row - link.start.row }, (_unused, offset) => rows[link.start.row + offset + 1]).some(
    (below) => below !== undefined && !below.isWrapped,
  );

/** The URLs on row `at` that run on past an agent's break at the right edge. */
export function wrappedUrlLinks(rows: TerminalRow[], at: number): RowLink[] {
  return computeRuleLinks(rows, at, urlRowRule).filter((link) => crossesAgentBreak(rows, link));
}
