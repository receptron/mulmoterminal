import { expect, it } from "vitest";
import type { OverviewWaiting } from "../../../../common/overview";
import { withDistinctTitles } from "../../../../src/components/overview/waitingTitles";

const item = (session: string, project: string, title: string): OverviewWaiting => ({
  session,
  project,
  title,
  question: null,
  answerable: false,
  asked: null,
});
const titles = (...items: OverviewWaiting[]): string[] => withDistinctTitles(items).map(({ title }) => title);

it("leaves a title alone that names its session within the project", () => {
  expect(titles(item("11111111-a", "me/app", "Fix"), item("22222222-a", "me/app", "Add"), item("33333333-a", "me/lib", "Fix"))).toEqual(["Fix", "Add", "Fix"]);
});
it("adds the session to a title two sessions of a project share, and stands it in for a missing one", () => {
  expect(titles(item("11111111-a", "me/app", "Fix"), item("22222222-a", "me/app", "Fix"), item("33333333-a", "me/app", ""))).toEqual([
    "11111111: Fix",
    "22222222: Fix",
    "33333333",
  ]);
});
it("has nothing to say of an empty list", () => expect(titles()).toEqual([]));
