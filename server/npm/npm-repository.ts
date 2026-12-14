// Pure: which repository a package.json `repository` field, or a git remote, names — as one
// comparable id (`host/project`), so a package on npm is linked only from a checkout of ITS
// repository and not from any directory that happens to share its name.
import { isRecord } from "../../common/isRecord.js";
import { forgeOf, projectPath, type RemoteForge } from "../git/forge-host.js";

// npm's shorthand hosts (`github:owner/repo`); a bare `owner/repo` means GitHub.
const SHORTHAND_HOSTS: Readonly<Record<string, string>> = { github: "github.com", gitlab: "gitlab.com", bitbucket: "bitbucket.org" };
const SHORTHAND = /^([a-z]+):([^/:\s]+\/[^:\s]+)$/;
const BARE_OWNER_REPO = /^[^/:@\s]+\/[^/:@\s]+$/;

/** The id of a forge a git remote resolved to: GitHub's `owner/repo`, GitLab's group path. */
export const repositoryIdOfForge = (forge: RemoteForge): string => `${forge.host}/${projectPath(forge) ?? forge.path}`.toLowerCase();

const urlOfField = (field: unknown): string | null => {
  if (typeof field === "string") return field.trim();
  return isRecord(field) && typeof field.url === "string" ? field.url.trim() : null;
};

function expandShorthand(url: string): string {
  if (BARE_OWNER_REPO.test(url)) return `https://github.com/${url}`;
  const shorthand = SHORTHAND.exec(url);
  const host = shorthand ? SHORTHAND_HOSTS[shorthand[1] ?? ""] : undefined;
  return host && shorthand ? `https://${host}/${shorthand[2]}` : url;
}

/** The id a package.json `repository` field (a string or `{ url }`) names, or null for none. */
export function repositoryIdOf(field: unknown): string | null {
  const url = urlOfField(field);
  if (!url) return null;
  const forge = forgeOf(expandShorthand(url));
  return forge ? repositoryIdOfForge(forge) : null;
}
