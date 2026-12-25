import { repoIdentity } from "../../common/repoEntry.js";
import { repoForDir } from "./forge-support.js";

type CloneOf = (repo: string) => Promise<string | null>;

/** The clone `cloneOf` names, with its origin read again: it goes by an answer that can be a minute old, and work must not
 *  begin in a clone that is another repository's by now. */
export const cloneToWorkIn =
  (cloneOf: CloneOf, repoOf: (dir: string) => Promise<{ repo: string | null } | null> = repoForDir): CloneOf =>
  async (repo) => {
    const dir = await cloneOf(repo);
    const found = dir === null ? null : await repoOf(dir);
    return found?.repo && repoIdentity(found.repo) === repoIdentity(repo) ? dir : null;
  };
