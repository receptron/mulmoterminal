import type { PullRequest } from "./turns.mjs";
import type { Window } from "./figures.mjs";

export interface CoupledFile {
  file: string;
  prs: number;
  fixPrsWithoutOther: number;
  fixExamples: number[];
}
export interface CoupledPair {
  /** The file changed in fewer PRs first: `share` is of its PRs. */
  files: [CoupledFile, CoupledFile];
  sameFolder: boolean;
  together: number;
  share: number;
  atLeast: number;
  byChance: number;
  overDays: number;
  examples: number[];
}
export interface Coupling {
  prs: number;
  largePrsLeftOut: number;
  filesCompared: number;
  pairsFound: number;
  pairsInSameFolder: number;
  pairs: CoupledPair[];
}
export interface SizeGroup {
  /** Changes of about one size, and those of them that hold the one file and the other. */
  all: number;
  one: number;
  two: number;
}
export function togetherByLuck(together: number, groups: readonly SizeGroup[]): number;
export function couplingOf(people: readonly PullRequest[], window: Window): Coupling;
