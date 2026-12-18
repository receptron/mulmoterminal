// Saving a file the Files pane shows to the device the app is open on, which may not be the machine
// the file is on: a remote host's cell (#3506), or the desktop's files seen from a phone.
import { RAW_DOWNLOAD_ON, RAW_DOWNLOAD_PARAM } from "../../common/rawDownload";
import { errorMessage, readErrorBody } from "../utils/fetchJson";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { rawFileSrc } from "./filesPreviewSrc";

// Longer than the gateway waits for a remote host (15s), so its own reason arrives before this gives up.
const DOWNLOAD_CHECK_TIMEOUT_MS = 20_000;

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
    const res = await fetchWithTimeout(url, undefined, DOWNLOAD_CHECK_TIMEOUT_MS);
    if (!res.ok) return errorMessage(await readErrorBody(res), res.status);
    await res.body?.cancel();
    save(url);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
