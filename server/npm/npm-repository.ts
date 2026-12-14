// Pure: which repository a package.json `repository` field, or a git remote, names — as one
// comparable id (`host/project`), so a package on npm is linked only from a checkout of ITS
// repository and not from any directory that happens to share its name.
import { isRecord } from "../../common/isRecord.js";
import { forgeOf, projectPath, type RemoteForge } from "../git/forge-host.js";

// npm's shorthand hosts (`github:owner/repo`); a bare `owner/repo` means GitHub.
const SHORTHAND_HOSTS: Readonly<Record<string, string>> = { github: "github.com", gitlab: "gitlab.com", bitbucket: "bitbucket.org" };
const SHORTHAND = /^([a-z]+):([^/:\s]+\/[^:\s]+)$/;
const BARE_OWNER_REPO = /^[^/:@\s]+\/[^/:@\s]+$/;

// A project needs an owner and a name at least; a lone segment is a user or group page, which two
// unrelated fields could both name.
const MIN_PROJECT_SEGMENTS = 2;

/** The id of a forge a git remote resolved to: GitHub's `owner/repo`, GitLab's group path, an
 *  unknown host's whole path — or null for a path that names no project (`github.com/o`, `gitlab.com/g`). */
export function repositoryIdOfForge(forge: RemoteForge): string | null {
  const project = projectPath(forge) ?? (forge.kind === "unknown" ? forge.path : null);
  if (!project || project.split("/").filter(Boolean).length < MIN_PROJECT_SEGMENTS) return null;
  return `${forge.host}/${project}`.toLowerCase();
}

const urlOfField = (field: unknown): string | null => {
  if (typeof field === "string") return field.trim();
  return isRecord(field) && typeof field.url === "string" ? field.url.trim() : null;
};

// `git+ssh://git@github.com:owner/repo.git` is scp syntax behind a scheme, which npm accepts and the
// URL parser reads as a port. The colon becomes a slash unless what follows it is a numeric port.
const SSH_PREFIXES = ["git+ssh://", "ssh://"];
const NUMERIC = /^\d+$/;

function scpPathBehindScheme(url: string): string {
  const prefix = SSH_PREFIXES.find((candidate) => url.toLowerCase().startsWith(candidate));
  if (!prefix) return url;
  const rest = url.slice(prefix.length);
  const authorityEnd = rest.includes("/") ? rest.indexOf("/") : rest.length;
  const authority = rest.slice(0, authorityEnd);
  const colon = authority.indexOf(":", authority.indexOf("@") + 1);
  if (colon === -1 || NUMERIC.test(authority.slice(colon + 1))) return url;
  return `${prefix}${authority.slice(0, colon)}/${rest.slice(colon + 1)}`;
}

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
  // The scp repair only for what the URL parser refused, so a bracketed IPv6 host keeps its colons.
  const forge = forgeOf(expandShorthand(url)) ?? forgeOf(scpPathBehindScheme(url));
  return forge ? repositoryIdOfForge(forge) : null;
}
