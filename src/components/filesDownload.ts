// Saving a file the Files pane shows to the device the app is open on, which may not be the machine
// the file is on: a remote host's cell (#3506), or the desktop's files seen from a phone.
import { RAW_DOWNLOAD_ON, RAW_DOWNLOAD_PARAM } from "../../common/rawDownload";
import { errorMessage, readErrorBody } from "../utils/fetchJson";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { rawFileSrc } from "./filesPreviewSrc";

// Longer than the gateway waits for a remote host (15s), so its own reason arrives before this gives up.
const DOWNLOAD_CHECK_TIMEOUT_MS = 20_000;
// The status without the file: a remote host on an older version leaves a file open when its answer is dropped.
const FIRST_BYTE = { headers: { range: "bytes=0-0" } };
const RANGE_NOT_SATISFIABLE = 416;

/** The raw route's URL for the file as a save, through the byte proxy on a remote host. */
export function fileDownloadUrl(cwd: string | null, pathRel: string, host: string | null): string {
  return `${rawFileSrc(cwd, pathRel, null, host)}&${RAW_DOWNLOAD_PARAM}=${RAW_DOWNLOAD_ON}`;
}

/** The browser's own save, streamed to disk. `download` is left empty so the server's header names the file. */
export function saveThroughLink(url: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Starts the save, or answers why it was refused. The status is asked for first because a refusal is
 * a JSON body, which a link would save to disk as if it were the file.
 */
export async function downloadFile(url: string, save: (url: string) => void = saveThroughLink): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(url, FIRST_BYTE, DOWNLOAD_CHECK_TIMEOUT_MS);
    // The server has the file open when it says this, and only an empty one has no first byte.
    const isEmptyFile = res.status === RANGE_NOT_SATISFIABLE;
    if (!res.ok && !isEmptyFile) return errorMessage(await readErrorBody(res), res.status);
    await res.body?.cancel();
    save(url);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
