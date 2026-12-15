// Whether the right pane, handed this absolute path, opens exactly this file (#4052). The pane reads
// a backslash as a separator and a `~/` under the cell as home, so on POSIX a name holding either
// would be listed as one file and opened as another. The checks are the reply strip's, for its reason.
import { isNetworkPath } from "../../../common/replyFiles.js";
import { namesAWindowsDevice } from "../../files/pathContainment.js";

const TILDE_FOLDER = /[\\/]~[\\/]/;

export function paneNamesExactly(absPath: string, windowsPaths: boolean): boolean {
  if (!windowsPaths && absPath.includes("\\")) return false;
  return !isNetworkPath(absPath) && !TILDE_FOLDER.test(absPath) && !namesAWindowsDevice(absPath, windowsPaths ? "win32" : "linux");
}
