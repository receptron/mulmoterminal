// Whether the right pane, handed this absolute path, opens exactly this file (#4052). The pane reads
// a backslash as a separator, a `~/` under the cell as home and a `C:` folder under it as a drive, so
// on POSIX a name holding any of them would be listed as one file and opened as another. The checks
// are the reply strip's, for its reason.
import { isNetworkPath } from "../../../common/replyFiles.js";
import { namesAWindowsDevice } from "../../files/pathContainment.js";

const TILDE_FOLDER = /[\\/]~[\\/]/;
// Mid-path only: a Windows path's own drive opens it, and can hold no second one.
const DRIVE_FOLDER = /[\\/][A-Za-z]:(?:[\\/]|$)/;

export function paneNamesExactly(absPath: string, windowsPaths: boolean): boolean {
  if (!windowsPaths && absPath.includes("\\")) return false;
  return (
    !isNetworkPath(absPath) && !TILDE_FOLDER.test(absPath) && !DRIVE_FOLDER.test(absPath) && !namesAWindowsDevice(absPath, windowsPaths ? "win32" : "linux")
  );
}
