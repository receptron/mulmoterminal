// A page, picture, PDF, video or sound outside the pane's root, open in the pane on its own (#4033).
// The raw and page routes serve only the workspace and live session directories, so the pane draws
// such a file from the one-file URL a click on it already gets for a tab (common/fileGrant.ts).
import { grantKind } from "../../common/fileGrant";
import { isOutsidePath } from "../components/filesOutsidePath";
import { isRemoteHost } from "../components/remoteCell";

/** The path to ask a one-file grant for, or null: only an outside file of a kind the grant serves,
 *  on a surface that grants (`grants`, the right pane) and on this machine — a grant is this
 *  server's, and a remote cell's file is not on it. */
export function outsideGrantPath(grants: boolean, host: string | null, pathRel: string): string | null {
  const name = pathRel.split("/").pop() ?? pathRel;
  return grants && !isRemoteHost(host) && isOutsidePath(pathRel) && grantKind(name) !== null ? pathRel : null;
}

/** The granted URL with the disk version on it, so a file rewritten on disk is fetched again; the
 *  granted route reads no query. */
export const withDiskVersion = (url: string, version: string | null): string => (version ? `${url}?v=${encodeURIComponent(version)}` : url);
