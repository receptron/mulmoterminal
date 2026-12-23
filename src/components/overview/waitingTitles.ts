import type { OverviewWaiting } from "../../../common/overview";

const SHORT_ID_LENGTH = 8;

/** The list with a short session id before every title that is empty or shared within its project, which tells two
 *  cards, and their buttons to a terminal, apart. Before it, since a card shows only the first lines of a long one. */
export function withDistinctTitles(waiting: readonly OverviewWaiting[]): OverviewWaiting[] {
  const shared = (item: OverviewWaiting): boolean =>
    waiting.some((other) => other.session !== item.session && other.project === item.project && other.title === item.title);
  return waiting.map((item) => {
    if (item.title && !shared(item)) return item;
    const id = item.session.slice(0, SHORT_ID_LENGTH);
    return { ...item, title: item.title ? `${id}: ${item.title}` : id };
  });
}
