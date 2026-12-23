import type { OverviewWaiting } from "../../../common/overview";

const SHORT_ID_LENGTH = 8;

/** The list with a short session id in every title that is empty or shared within its project, so that no two
 *  cards, nor their buttons to a terminal, read the same. */
export function withDistinctTitles(waiting: readonly OverviewWaiting[]): OverviewWaiting[] {
  const shared = (item: OverviewWaiting): boolean =>
    waiting.some((other) => other.session !== item.session && other.project === item.project && other.title === item.title);
  return waiting.map((item) => {
    if (item.title && !shared(item)) return item;
    const id = item.session.slice(0, SHORT_ID_LENGTH);
    return { ...item, title: item.title ? `${item.title} (${id})` : id };
  });
}
